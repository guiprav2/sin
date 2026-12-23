#!/usr/bin/env python3
# Makes the RVC templates in this folder: RVC's network (RVC-Project, MIT, see LICENSE-RVC) exported to ONNX once per
# shape of model, with its weights left out (and gzipped). bin/rvc.mjs fills one with the weights of an RVC voice (.pth), in plain
# JavaScript, so nobody who installs a voice needs Python. Run it only to add a shape (see SHAPES):
#   python3 -P bin/rvc/make-templates.py [template names, to make only those]
# It needs torch (CPU is enough) and onnx, and downloads RVC's code at the commit below.
import gzip, os, sys, tempfile, urllib.request

here = os.path.dirname(os.path.abspath(__file__))
COMMIT = '20240604'  # a branch of RVC-Project/Retrieval-based-Voice-Conversion-WebUI that keeps models_onnx.py
FILES = ['models_onnx.py', 'attentions_onnx.py', 'commons.py', 'modules.py', 'transforms.py']
# The shapes RVC trains: its configs/v1 and configs/v2 (v2's 40k uses v1's), each for both versions
UPS = {32000: [([10, 4, 2, 2, 2], [16, 16, 4, 4, 4]), ([10, 8, 2, 2], [20, 16, 4, 4])], 40000: [([10, 10, 2, 2], [16, 16, 4, 4])], 48000: [([10, 6, 2, 2, 2], [16, 16, 4, 4, 4]), ([12, 10, 2, 2], [24, 20, 4, 4])]}
SHAPES = [(v, sr, u, k) for v in ('v1', 'v2') for sr, l in UPS.items() for u, k in l]


# What makes one network differ from another, of those RVC trains: its version, sample rate and upsampling. The rest of
# its config is the same in all of them (bin/rvc.mjs checks it), but for the number of speakers, which only changes a
# weight's shape.
def name(cfg, version):
    return '%s-%d-%s-%s.onnx.gz' % (version, cfg[17], '.'.join(map(str, cfg[12])), '.'.join(map(str, cfg[14])))


def main():
    import torch, onnx
    src = tempfile.mkdtemp()
    pack = os.path.join(src, 'infer', 'lib', 'infer_pack')
    os.makedirs(pack)
    for d in ('infer', 'infer/lib', 'infer/lib/infer_pack'):
        open(os.path.join(src, d, '__init__.py'), 'w').close()
    for f in FILES:
        code = urllib.request.urlopen(f'https://raw.githubusercontent.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI/{COMMIT}/infer/lib/infer_pack/{f}').read().decode()
        # (newer torch has no torch.jit.script, and the exporter doesn't need it)
        code = code.replace('\r\n', '\n').replace('@torch.jit.script\n', '')
        open(os.path.join(pack, f), 'w').write(code)
    sys.path.insert(0, src)
    from infer.lib.infer_pack.models_onnx import SynthesizerTrnMsNSFsidM

    class Voice(torch.nn.Module):
        # What bin/singer.mjs feeds an RVC voice, with the noise made inside (as RVC's own inference does, at 0.66666)
        def __init__(s, net): super().__init__(); s.net = net
        def forward(s, phone, phone_lengths, pitch, nsff0, sid):
            n = s.net
            g = n.emb_g(sid.unsqueeze(0)).transpose(1, 2)
            m_p, logs_p, x_mask = n.enc_p(phone, pitch, phone_lengths)
            z_p = (m_p + torch.exp(logs_p) * torch.randn_like(m_p) * 0.66666) * x_mask
            z = n.flow(z_p, x_mask, g=g, reverse=True)
            return n.dec(z * x_mask, nsff0, g=g)

    for version, sr, ups, upk in SHAPES:
        cfg = [1025, 32, 192, 192, 768, 2, 6, 3, 0, '1', [3, 7, 11], [[1, 3, 5]] * 3, ups, 512, upk, 109, 256, sr]
        out = os.path.join(here, name(cfg, version))
        # (with names of templates given, only those: each takes a GB or two of memory to export)
        if sys.argv[1:] and os.path.basename(out) not in sys.argv[1:]: continue
        net = SynthesizerTrnMsNSFsidM(*cfg, is_half=False, version=version).eval()
        # Every weight its own random values: the exporter merges weights that are equal (an untrained network's layer
        # norms are all ones and zeros, some of its flow's layers all zeros), and a merged weight would give every layer
        # the first one's values once filled in
        with torch.no_grad():
            for p in net.parameters(): p.normal_()
        T = 200
        args = (torch.rand(1, T, 256 if version == 'v1' else 768), torch.tensor([T]).long(), torch.randint(5, 255, (1, T)), torch.rand(1, T) * 300 + 100, torch.LongTensor([0]))
        tmp = out + '.full'
        torch.onnx.export(Voice(net).eval(), args, tmp, dynamo=False, input_names=['phone', 'phone_lengths', 'pitch', 'nsff0', 'sid'], output_names=['audio'],
                          dynamic_axes={'phone': [1], 'pitch': [1], 'nsff0': [1], 'audio': [2]}, do_constant_folding=False, opset_version=17)
        m = onnx.load(tmp)
        os.remove(tmp)
        keys = set(net.state_dict().keys())
        names = {t.name for t in m.graph.initializer}
        lost = [k for k in keys if not k.startswith('enc_q.') and 'net.' + k not in names and k in dict(net.named_parameters())]
        assert not lost, 'weights merged or left out: %s' % lost[:8]
        for t in m.graph.initializer:
            # every weight is the voice's, by its name in the .pth after "net.": only its name, type and shape stay
            assert t.name.startswith('net.') and t.name[4:] in keys, t.name
            t.ClearField('raw_data'); t.ClearField('float_data'); t.ClearField('int64_data'); t.ClearField('int32_data')
        m.producer_name = 'sin make-templates.py'
        with gzip.open(out, 'wb', 9) as f: f.write(m.SerializeToString())
        print(os.path.basename(out), os.path.getsize(out))


if __name__ == '__main__':
    main()

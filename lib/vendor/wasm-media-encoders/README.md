# wasm-media-encoders 0.7.0

Vendored, unmodified, from https://github.com/arseneyr/wasm-media-encoders: the UMD build and the two WASM binaries, loaded by `lib/encode.js` only when a song is exported as MP3 or OGG.

| File | Contains | License | Source it was built from |
|---|---|---|---|
| `WasmMediaEncoder.min.js` | The wrapper, also part of both binaries | MIT ([LICENSE](LICENSE)) | [v0.7.0](https://github.com/arseneyr/wasm-media-encoders/tree/v0.7.0) |
| `mp3.wasm` | [LAME](https://lame.sourceforge.io) 3.100, by The LAME Project | LGPL 2.0 or later ([LICENSE-lame.txt](LICENSE-lame.txt)) | [98db548](https://github.com/arseneyr/lame/tree/98db548e8e851defbba3184125ce10725355c332) |
| `ogg.wasm` | [libogg](https://xiph.org/ogg/), by the Xiph.Org Foundation | BSD ([LICENSE-libogg.txt](LICENSE-libogg.txt)) | [bada457](https://github.com/xiph/ogg/tree/bada45718453ac27b56773ae663f7e65112f6a6e) |
| `ogg.wasm` | [libvorbis](https://xiph.org/vorbis/), by the Xiph.Org Foundation | BSD ([LICENSE-libvorbis.txt](LICENSE-libvorbis.txt)) | [0657aee](https://github.com/xiph/vorbis/tree/0657aee69dec8508a0011f47f3b69d7538e9d262) |

Sin uses LAME for MP3 export. To use your own build of LAME, build `mp3.wasm` from the sources above, following the [v0.7.0 Makefile](https://github.com/arseneyr/wasm-media-encoders/blob/v0.7.0/Makefile), and replace the file here. Sin loads it as a separate file.

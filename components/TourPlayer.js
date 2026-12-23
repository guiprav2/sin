// A tour in a frame: a poster with a play button, then a real Sin that plays the tour. On small screens, and for a part that sings (it needs the bridge), the tour's video. Props: part (0 to 7).
export default class TourPlayer {
  constructor(props) { this.props = props; }
  get p() { return state.landing.players[this.props.part]; }
  get frameId() { return `tour-frame-${this.props.part}`; }
  get videoId() { return `tour-video-${this.props.part}`; }
  get screenId() { return `tour-screen-${this.props.part}`; }
}

// The app's clock starts here in every clip and screenshot, so a re-run shows the same busy mid-month week.
// Neutral time zone, since the event editor names it.
const TIME_ZONE = 'Europe/London';
process.env.TZ = TIME_ZONE;
const NOW = new Date('2027-01-13T10:20:00');
const shiftClock = (offset) => {
  const Real = Date;
  window.Date = class extends Real {
    constructor(...a) {
      if (a.length) super(...a);
      else super(Real.now() + offset);
    }
    static now() {
      return Real.now() + offset;
    }
  };
};

module.exports = { NOW, TIME_ZONE, shiftClock };

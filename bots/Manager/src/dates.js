const fmtDate = ms => `<t:${Math.floor(Number(ms) / 1000)}:F>`;

function addMonths(t, m) {
  const d = new Date(t), day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + m);
  // Le 31 janvier + 1 mois donne le 28 février, pas le 3 mars.
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

module.exports = { addMonths, fmtDate };

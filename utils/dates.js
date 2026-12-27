// Ajoute (ou retire) des mois. Le 31 janvier + 1 mois donne le 28 février, pas le 3 mars : un mois payé reste un mois.
function addMonths(t, months) {
  const d = new Date(t), day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

module.exports = { addMonths };

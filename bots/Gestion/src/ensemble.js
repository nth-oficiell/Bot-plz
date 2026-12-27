// Fait plusieurs actions Discord en même temps (5 par défaut) au lieu d'une par une : tous les salons d'un serveur
// passent bien plus vite. Une action refusée n'arrête pas les autres. Renvoie le nombre de réussites.
module.exports = async function ensemble(list, action, limit = 5) {
  const todo = [...list];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < todo.length) {
      const item = todo[next++];
      try { await action(item); done++; } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, todo.length) }, worker));
  return done;
};

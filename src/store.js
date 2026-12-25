// Récord y ajustes en este navegador. Si el almacenamiento falla, el juego sigue.
const KEY = 'rexwheels.';

export const store = {
  get(name, fallback) {
    try {
      const v = localStorage.getItem(KEY + name);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(name, value) {
    try {
      localStorage.setItem(KEY + name, JSON.stringify(value));
    } catch {
      /* sin almacenamiento: no pasa nada */
    }
  },
};

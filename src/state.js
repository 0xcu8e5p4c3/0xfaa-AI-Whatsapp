// src/state.js
// Shared state — hindari circular dependency antara whatsapp.js dan telegram.js

let botPaused = false;

const isPaused = () => botPaused;
const setPaused = (value) => { botPaused = value; };

module.exports = { isPaused, setPaused };

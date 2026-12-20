// The four minds and the shape of their world. Shared by the worker, the
// Three.js stage, and the HUD.

export const GRID = { cols: 64, rows: 64, cell: 0.16 };

export const AGENTS = [
  {
    id: 0,
    name: "Rook",
    role: "The Expander",
    color: "#ff6b5e",
    home: { x: 0.25, y: 0.25 },
  },
  {
    id: 1,
    name: "Atlas",
    role: "The Strategist",
    color: "#6aa8ff",
    home: { x: 0.75, y: 0.25 },
  },
  {
    id: 2,
    name: "Moss",
    role: "The Warden",
    color: "#7be08a",
    home: { x: 0.25, y: 0.75 },
  },
  {
    id: 3,
    name: "Jinx",
    role: "The Trickster",
    color: "#ffd24a",
    home: { x: 0.75, y: 0.75 },
  },
];

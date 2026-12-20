// Visual identities for the four minds. The names and roles come from the
// wasm kernel's manifest; the colors, skin, hair, and seat angles live here.

export const SEAT_RADIUS = 2.2;

export const PERSONAS = [
  {
    id: 0,
    color: "#d97757",
    clothing: "#b65f4d",
    trousers: "#3d2f2a",
    skin: "#e6b596",
    hair: "#3a2a24",
    style: "bob",
    angle: 255,
  },
  {
    id: 1,
    color: "#8fae8b",
    clothing: "#5d8066",
    trousers: "#2f3a33",
    skin: "#c8936c",
    hair: "#2d231f",
    style: "short",
    angle: 210,
  },
  {
    id: 2,
    color: "#b39adf",
    clothing: "#7c69a8",
    trousers: "#3a3048",
    skin: "#f0c6a4",
    hair: "#2b1d19",
    style: "long",
    angle: 150,
  },
  {
    id: 3,
    color: "#e0b86b",
    clothing: "#b08a4e",
    trousers: "#38322b",
    skin: "#ad7855",
    hair: "#d6cec0",
    style: "short",
    angle: 105,
  },
];

export function seatPosition(angleDeg, radius = SEAT_RADIUS) {
  const angle = (angleDeg * Math.PI) / 180;
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius };
}

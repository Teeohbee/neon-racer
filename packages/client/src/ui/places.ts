/** Where in the city each track runs, for the broadcast's captions. */
const PLACES: Record<string, string> = {
  "Kidney Bean": "The docks",
  Serpent: "The canals",
  Paperclip: "The money district",
  Dogbone: "Festival square",
  "Chicane Ring": "The night market",
  Crown: "The temple quarter",
  Arrowhead: "The foundry",
  Lightning: "The power yards",
  Starfish: "The sky gardens",
  Hook: "The stadium",
  Interchange: "The docks, after dark",
  Pretzel: "The canals, twice over",
};

export const placeOf = (track: string): string => PLACES[track] ?? "Somewhere over the city";

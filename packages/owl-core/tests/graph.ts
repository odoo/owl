import type { Atom, ComputationAtom } from "../src/computations";

export function observersOf(atom: Atom) {
  const readers: ComputationAtom[] = [];
  for (let link = atom.observers; link; link = link.next) {
    readers.push(link.reader);
  }
  return readers;
}

export function sourcesOf(reader: ComputationAtom) {
  const sources: Atom[] = [];
  for (let link = reader.sources; link; link = link.nextSource) {
    sources.push(link.source);
  }
  return sources;
}

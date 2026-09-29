// content-structure.json, read as collections.
//
// The file the app reads is the composition itself: it is written by hand,
// committed in app_content/, and a git tag on it is a release. The reader and
// the validator both want it in one generalised shape — a collection of refs,
// whether it is a program in an age track or a card in the Library tab — so
// this is the one place that turns the app's flat file into that shape.

/** A tag that names a release: v1.11, V1.12.2. Anything else — content-v1.10 — is not one. */
export const isReleaseTag = (name) => /^v\d+(\.\d+)*$/i.test(name);

/** Version ids compared part by part as numbers: v1.10 is newer than v1.9, and V1.12 is v1.12. */
export function compareVersions(a, b) {
  const parts = (v) => v.replace(/^v/i, '').split('.').map(Number);
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return a.localeCompare(b);
}

/**
 * The flat file as collections:
 *
 *   programs: { tracks, collections }   a program per (id, track), kind "program"
 *   explore:  { sections }              a section holds cards or a flat items list
 *   items:    [id]                      everything it lists, in first-seen order
 *
 * A card keeps a reference to the object it was read from, as `card`: that is
 * where its `imageId` lives, and what a picture dropped on it writes to.
 */
export function readStructure(structure) {
  const tracks = Object.keys(structure?.programs || {});
  const refs = (ids) => (Array.isArray(ids) ? ids : []).map((ref) => ({ ref }));

  const collections = [];
  for (const track of tracks) {
    for (const program of structure.programs[track] || []) {
      collections.push({
        id: program.id,
        kind: 'program',
        title: program.title,
        audience: { dogAge: track },
        items: refs(program.contentIds),
      });
    }
  }

  const sections = Object.entries(structure?.explore || {}).map(([id, section]) =>
    section.cards
      ? {
          id,
          title: section.title,
          collections: section.cards.map((card) => ({
            id: card.id,
            kind: 'troubleshooting-card',
            title: card.title,
            imageId: card.imageId,
            items: refs(card.contentIds),
            card,
          })),
        }
      : { id, title: section.title, items: refs(section.contentIds) },
  );

  const items = [];
  const seen = new Set();
  const note = (list) => {
    for (const { ref } of list) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      items.push(ref);
    }
  };
  for (const c of collections) note(c.items);
  for (const s of sections) {
    for (const c of s.collections || []) note(c.items);
    note(s.items || []);
  }

  return { programs: { tracks, collections }, explore: { sections }, items };
}

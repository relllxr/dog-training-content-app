// Adapt both Library formats to the same collections used by the reader and CI.

export const isReleaseTag = (name) => /^v\.?\d+(\.\d+)*$/i.test(name);

export function compareVersions(a, b) {
  const parts = (v) => v.replace(/^v\.?/i, '').split('.').map(Number);
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return a.localeCompare(b);
}

export const COMMAND_GROUP_IDS = ['basic', 'advanced', 'tricks'];
export const TOPIC_IDS = [
  'potty-training', 'leash-walking', 'barking', 'food-nutrition', 'unwanted-behavior', 'health-care',
  'basic-obedience', 'home-alone', 'tricks-fun', 'meeting-others', 'settling-relaxation', 'dog-essentials',
];

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';

function requireShape(condition, path, expected) {
  if (!condition) throw new Error(`${path}: expected ${expected}`);
}

function refs(ids, path) {
  requireShape(Array.isArray(ids) && ids.every(isText), path, 'an array of content IDs');
  return ids.map((ref) => ({ ref }));
}

function section(value, id, type, path) {
  requireShape(isObject(value) && isText(value.title), path, 'a section with a title');
  return { id, title: value.title, type, items: refs(value.contentIds, `${path}.contentIds`) };
}

function groupedCollection(value, kind, sections) {
  return {
    id: value.id,
    title: value.title,
    imageId: value.imageId,
    kind,
    sections,
    items: sections.flatMap((entry) => entry.items),
  };
}

function readTopicsLibrary(explore) {
  const { commands, topics } = explore;
  requireShape(!('troubleshooting' in explore) && !('articles' in explore), 'explore', 'Commands and Topics');
  requireShape(isObject(commands) && isText(commands.title) && Array.isArray(commands.groups),
    'explore.commands', 'a title, preview IDs and groups');
  requireShape(isObject(topics) && isText(topics.title) && Array.isArray(topics.cards),
    'explore.topics', 'a title and topic cards');

  const groups = commands.groups.map((group, i) => {
    const path = `explore.commands.groups[${i}]`;
    requireShape(isObject(group) && isText(group.id), path, 'a command group with an ID');
    return section(group, group.id, 'command', path);
  });
  const cards = topics.cards.map((topic, i) => {
    const path = `explore.topics.cards[${i}]`;
    requireShape(isObject(topic) && isText(topic.id) && isText(topic.title), path, 'a topic with an ID and title');
    return groupedCollection(topic, 'topic', [
      section(topic.articles, 'articles', 'article', `${path}.articles`),
      section(topic.commands, 'commands', 'command', `${path}.commands`),
    ]);
  });
  return [
    {
      id: 'commands', title: commands.title, type: 'command',
      items: refs(commands.previewIds, 'explore.commands.previewIds'),
      collections: [groupedCollection({ id: 'all-commands', title: commands.title }, 'command-catalog', groups)],
    },
    { id: 'topics', title: topics.title, collections: cards },
  ];
}

function readLegacyLibrary(explore) {
  return Object.entries(explore).map(([id, value]) => {
    const path = `explore.${id}`;
    requireShape(isObject(value) && isText(value.title), path, 'a section with a title');
    if (!('cards' in value)) {
      return section(value, id, { articles: 'article', commands: 'command' }[id], path);
    }
    requireShape(Array.isArray(value.cards) && !('contentIds' in value), path, 'cards or content IDs');
    return {
      id,
      title: value.title,
      collections: value.cards.map((card, i) => {
        const cardPath = `${path}.cards[${i}]`;
        requireShape(isObject(card) && isText(card.id) && isText(card.title), cardPath, 'a card with an ID and title');
        return {
          id: card.id, title: card.title, kind: 'troubleshooting-card', imageId: card.imageId,
          items: refs(card.contentIds, `${cardPath}.contentIds`), card,
        };
      }),
    };
  });
}

/** Read the composition of a single locale at a single branch or tag. */
export function readStructure(structure) {
  requireShape(isObject(structure?.programs), 'programs', 'age tracks');
  requireShape(isObject(structure.explore), 'explore', 'Library sections');
  const tracks = Object.keys(structure.programs);
  const collections = tracks.flatMap((track) => {
    const path = `programs.${track}`;
    requireShape(Array.isArray(structure.programs[track]), path, 'an array of programs');
    return structure.programs[track].map((program, i) => {
      const programPath = `${path}[${i}]`;
      requireShape(isObject(program) && isText(program.id) && isText(program.title), programPath, 'a program with an ID and title');
      return {
        id: program.id, title: program.title, kind: 'program', audience: { dogAge: track },
        items: refs(program.contentIds, `${programPath}.contentIds`),
      };
    });
  });
  const commands = structure.explore.commands;
  const isTopics = 'topics' in structure.explore ||
    (isObject(commands) && ('groups' in commands || 'previewIds' in commands));
  const sections = isTopics ? readTopicsLibrary(structure.explore) : readLegacyLibrary(structure.explore);
  const items = new Set(collections.flatMap((collection) => collection.items.map(({ ref }) => ref)));
  for (const entry of sections) {
    for (const collection of entry.collections || []) {
      for (const { ref } of collection.items) items.add(ref);
    }
    for (const { ref } of entry.items || []) items.add(ref);
  }
  return { programs: { tracks, collections }, explore: { format: isTopics ? 'topics' : 'legacy', sections }, items: [...items] };
}

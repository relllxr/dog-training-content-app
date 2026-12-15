// Where things live in the repository — the one place that says so.
//
// Everything the iOS app takes is under app_content/. The developer pulls that
// folder at a tag and a script on the app side lays it out, so the names inside
// it are the ones that script already reads: the folder names of the 1.10
// delivery, capitals included. Nothing outside app_content/ goes into the app.
//
// The reader and the tools in tools/ both import this, so a folder cannot be
// renamed for one of them and not the other.

export const APP_CONTENT = 'app_content';

export const LAYOUT = {
  /** `<id>.json`, flat — the file name is the id. */
  items: 'app_content/jsons',
  /** What the app shows: programs and the Library tab. Written by hand, committed, tagged. */
  structure: 'app_content/content-structure.json',
  /** By the kind of slot a picture fills. See docs/assets.md. */
  images: {
    cover: 'app_content/Images/infoscreen',
    screen: 'app_content/Images/Content',
    preview: 'app_content/Images/Previews',
    card: 'app_content/Images/troubleshooting',
    topic: 'app_content/Images/topics',
  },
};

export const LOCALES = {
  en: { items: LAYOUT.items, structure: LAYOUT.structure, screens: LAYOUT.images.screen },
  es: {
    items: `${LAYOUT.items}/es`,
    structure: `${LAYOUT.items}/es/content-structure.json`,
    screens: `${LAYOUT.images.screen}/es`,
  },
};

/**
 * The two pictures an item is listed and opened with, as the names that follow
 * `preview_` and that sit in `infoscreen/`.
 *
 * An article or a command names its cover in `imageId`, and its preview is
 * found by its id alone. A quiz has no cover — its info screen is drawn by the
 * app — and its `imageId` names the preview instead, one picture that every
 * quiz shares: `quiz_p1`, stored as `Previews/preview_quiz_p1`.
 */
export function itemPictures(item) {
  if (item.type === 'quiz') return { cover: null, preview: item.imageId ?? null };
  return { cover: item.imageId ?? null, preview: item.id };
}

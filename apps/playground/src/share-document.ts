import type { Changes } from './changes';
import { encodeDocument, shareLink } from './share';
import type { ShareOptions } from './share-options';
import { contentsText, shareFailureText } from './share-texts';
import type { ShareableState } from './shareable-state';

const CHANGED = 'The text or sharing options changed while making the link; press Share link again.';

/** Share link: makes a link of the text and what the reader agreed to include, shows it in the address bar and copies it. */
export async function shareDocument({ source, edits, options, state, showLink, locale, say }: {
  source: HTMLTextAreaElement; edits: Changes; options: Pick<ShareOptions, 'chosen'>; state: ShareableState;
  /** Puts the hash in the address bar and returns the whole address. */
  showLink: (hash: string) => string;
  locale: string; say: (text: string) => void;
}): Promise<void> {
  try {
    const text = source.value;
    const asked = options.chosen();
    const notEdited = edits.since();
    const sameText = () => notEdited() && source.value === text;
    // Consent and the source must stay the same across the worker/encoding awaits.
    const stillCurrent = () => {
      const now = options.chosen();
      return sameText() && now.values === asked.values && now.quiz === asked.quiz;
    };
    if (state.unaccepted() && (asked.values || asked.quiz)) {
      say('Open View successfully before including the sender’s values or quiz answers. Untick the sharing options to share the source only.');
      return;
    }
    const quiz = asked.quiz ? state.quiz() : undefined;
    const inputs = asked.values ? await state.values(text, sameText) : undefined;
    if (!stillCurrent()) {
      say(CHANGED);
      return;
    }
    if (asked.values && !inputs) {
      say('Could not render current values for this link. Try again, or untick Include my values to share the source.');
      return;
    }
    const hash = await shareLink(text, edits.count, value => encodeDocument(value, inputs, quiz));
    if (hash === undefined || !stillCurrent()) {
      say(CHANGED);
      return;
    }
    const url = showLink(hash);
    const contents = contentsText(hash, asked);
    try {
      await navigator.clipboard.writeText(url);
      say(`Link copied (${url.length.toLocaleString(locale)} characters). ${contents}`);
    } catch {
      say(`Link is in the address bar; copy it from there. ${contents}`);
    }
  } catch (e) {
    say(shareFailureText(e, locale));
  }
}

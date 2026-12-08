import { filterGames, GAMES, gameHref, TAGS, type Game, type Tag } from './games';

const TAG_LABELS: Record<Tag, string> = {
  arcade: 'Arcade',
  puzzle: 'Puzzle',
  '3d': '3D',
  multiplayer: 'Multiplayer',
  idle: 'Idle',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function required<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id} in index.html`);
  return node as T;
}

/** One cabinet: a lit name panel, the thumbnail as its screen, then the blurb and the controls. */
function renderCabinet(game: Game): HTMLLIElement {
  const item = el('li', 'cabinets__item');
  const link = el('a', 'cabinet game');
  link.href = gameHref(game);
  if (game.kind === 'external') {
    link.target = '_blank';
    link.rel = 'noopener';
  }

  const screen = el('div', 'screen game__screen');
  const img = el('img');
  img.src = game.thumbnail;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  screen.append(img);

  const deck = el('div', 'game__deck');
  deck.append(el('p', 'game__blurb', game.blurb));
  if (game.kind === 'external' && game.note) deck.append(el('p', 'game__note', game.note));

  const meta = el('ul', 'game__meta');
  for (const tag of game.tags) meta.append(el('li', 'game__tag', TAG_LABELS[tag]));
  meta.append(el('li', 'game__stack', game.stack));
  deck.append(meta);

  const controls = el('div', 'game__controls');
  controls.append(
    el('span', 'game__stick'),
    el('span', 'game__where', game.kind === 'local' ? 'Plays here' : 'Opens in a new tab'),
    el('span', 'game__play', 'Play'),
  );
  deck.append(controls);

  link.append(el('h2', 'game__marquee', game.title), screen, deck);
  link.setAttribute('aria-label', `Play ${game.title}${game.kind === 'external' ? ' (opens in a new tab)' : ''}`);
  item.append(link);
  return item;
}

function renderGames(list: HTMLElement, count: HTMLElement, tag: Tag | null): void {
  const games = filterGames(GAMES, tag);
  list.replaceChildren(...games.map(renderCabinet));
  count.textContent = `${games.length} ${games.length === 1 ? 'game' : 'games'}${tag ? ` tagged ${TAG_LABELS[tag]}` : ''}`;
}

function renderFilters(container: HTMLElement, onChange: (tag: Tag | null) => void): void {
  const usedTags = TAGS.filter((tag) => GAMES.some((game) => game.tags.includes(tag)));
  const options: readonly (Tag | null)[] = [null, ...usedTags];
  const buttons = options.map((tag) => {
    const button = el('button', 'pill', tag ? TAG_LABELS[tag] : 'All');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(tag === null));
    button.addEventListener('click', () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      onChange(tag);
    });
    return button;
  });
  container.replaceChildren(
    ...buttons.map((button) => {
      const item = el('li');
      item.append(button);
      return item;
    }),
  );
}

const list = required<HTMLUListElement>('games');
const count = required<HTMLParagraphElement>('count');
renderFilters(required<HTMLUListElement>('filters'), (tag) => renderGames(list, count, tag));
renderGames(list, count, null);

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

function renderCard(game: Game): HTMLLIElement {
  const item = el('li', 'card');
  const link = el('a', 'card__link');
  link.href = gameHref(game);
  if (game.kind === 'external') {
    link.target = '_blank';
    link.rel = 'noopener';
  }

  const media = el('div', 'card__media');
  const img = el('img');
  img.src = game.thumbnail;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  media.append(img);
  media.append(
    el('span', `card__badge card__badge--${game.kind}`, game.kind === 'local' ? 'Plays here' : 'Opens new tab'),
  );

  const body = el('div', 'card__body');
  body.append(el('h2', 'card__title', game.title));
  body.append(el('p', 'card__blurb', game.blurb));
  if (game.kind === 'external' && game.note) body.append(el('p', 'card__note', game.note));

  const meta = el('div', 'card__meta');
  const tags = el('ul', 'card__tags');
  for (const tag of game.tags) tags.append(el('li', 'card__tag', TAG_LABELS[tag]));
  meta.append(tags, el('span', 'card__stack', game.stack));
  body.append(meta);

  body.append(el('span', 'card__cta', game.kind === 'local' ? 'Play' : 'Play ↗'));

  link.append(media, body);
  link.setAttribute('aria-label', `Play ${game.title}${game.kind === 'external' ? ' (opens in a new tab)' : ''}`);
  item.append(link);
  return item;
}

function renderGames(list: HTMLElement, count: HTMLElement, tag: Tag | null): void {
  const games = filterGames(GAMES, tag);
  list.replaceChildren(...games.map(renderCard));
  count.textContent = `${games.length} ${games.length === 1 ? 'game' : 'games'}${tag ? ` tagged ${TAG_LABELS[tag]}` : ''}`;
}

function renderFilters(container: HTMLElement, onChange: (tag: Tag | null) => void): void {
  const usedTags = TAGS.filter((tag) => GAMES.some((game) => game.tags.includes(tag)));
  const options: readonly (Tag | null)[] = [null, ...usedTags];
  const buttons = options.map((tag) => {
    const button = el('button', 'chip', tag ? TAG_LABELS[tag] : 'All');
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

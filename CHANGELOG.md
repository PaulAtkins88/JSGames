# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Rubble Rumble in the catalogue: a falling-block battle for 2 to 6 players, with online rooms you
  join by code. The card appears on the first site build after the room server URL is set.
- Rubble Rumble line-clear attacks: clearing 2, 3 or 4 lines sends 1, 2 or 3 rows of rubble to the player you
  aim at, after cancelling your own incoming rubble first. Aim with Tab, the keys 1 to 6 or a tap on their board,
  and watch the incoming meter beside your board.
- Rubble Rumble charges: every 2 lines you clear puts a charge on a block in your stack, and clearing
  its row puts it in your bank of 5. E fires the front charge at your aim, Q fires it on yourself and R
  moves it to the back (three buttons on a phone). The first three are attacks: Rubble adds a rubble
  row, Spike stacks a 3-high rubble column and Tilt shifts the whole stack one column. They land after
  the target's next lock.
- Rubble Rumble tactic and defence charges, now placed on stacks with the attack charges: Leech
  steals the front charge from your aim's bank, Echo doubles your next line-clear attack, Sweep
  clears your bottom 2 rows, Settle drops every block to the floor of its column and Shield clears
  your incoming. Each has its own icon, and the bank shows "Echo ready" while an Echo waits. Your
  own Sweep and Settle land before incoming rubble, and a Leech at an empty bank stays in yours.
- Rubble Rumble reconnects: if your connection drops, the page rejoins the room by itself, and a reload or
  a restored tab takes your seat back. You have 30 seconds in a round (then you are knocked out but keep
  your seat and wins) and 2 minutes in the lobby. Players who dropped show as reconnecting, and a round
  can start without them. If the host drops, the next connected seat becomes host. Leave room frees your
  seat at once.
- Rubble Rumble late joiners: join a room mid-round and you watch every board until the next round.
- Rubble Rumble limits: the room server now closes sockets that send too much, too fast or nothing, locks
  a piece that waited too long (a hidden tab, say) where it spawned, and refuses locks sooner than a
  person could play them.
- Catalogue links to Pro Court Squash 3D, Neon Doom Pit and Paperclips, which open in a new tab.
- Tag filters (Arcade, Puzzle, 3D, Multiplayer, Idle) on the catalogue.
- Snake: WASD keys, swipe controls on phones and turning corner sprites.
- Tetris (React) has a "Back to the arcade" link.

### Changed

- Tetris has one Start button, which becomes Restart once a game is under way, in place of
  separate Start and Reset buttons that did the same thing.
- Tetris asks for your name whenever your score makes the top 20 high scores, not only when it beats
  the best score.
- Catalogue redesigned as Paul's Arcade, with readable text and a layout that fits phones.
- New arcade look across the site: each game on the catalogue is a cabinet with a lit name sign,
  a screen and a Play button, on a neon carpet. Tetris and Snake now sit in the same cabinets, with
  LED score readouts, chunky buttons and a link back to the arcade.
- Tetris keeps the board beside the scores and buttons on a phone, so they fit on one screen.
- Snake shows the score and best score under the board instead of drawing the score over it.
- Tetris music is now a proper on/off button you can reach with the keyboard.
- Tetris and Snake rewritten in TypeScript on Vite, with unit tests for the game rules.
- Snake's board scales to fit small screens.
- Tetris music starts when you press Start (browsers block it on page load).

### Fixed

- The Tetris high scores box is now a proper dialog: focus moves into it, Escape or a click
  outside closes it, and keys no longer move pieces behind it.
- Snake no longer crashes on load, and can no longer turn back into itself.
- Snake shows your saved high score when the page opens.
- Tetris Restart and Reset now start a new game instead of freezing the board.
- Tetris clears full lines before it checks for game over.
- Tetris no longer drops a piece several rows after you resume from a pause.
- Tetris keeps your best score between visits.
- Catalogue screenshots for Pro Court Squash 3D, Neon Doom Pit, Paperclips and Tetris (React) now
  fit their screens, so the edges are no longer cut off.

### Security

- Tetris high scores now go through a small server that checks each score and saves one entry at a
  time. Nobody can overwrite or wipe the table any more, and the page no longer loads the
  end-of-support AWS SDK v2 script.
- Tetris ignores keys and swipes while paused, and no longer scrolls the page while you play.
- Tetris no longer overwrites the high score table when it cannot load it, and skips a blank name.

## [1.0.0] - 2023-12-31

### Added

- Catalogue page with Tetris, Tetris (React) and Snake.
- Tetris with next-piece preview, music, sound effects, touch controls and a shared high score table.
- Snake with sprites, sound effects and a local high score.

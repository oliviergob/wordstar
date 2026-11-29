# Gameplay and energy specification

Status: proposed. Date: 28 November 2026.

## Purpose

Help the children practise spelling consistently, with short arcade breaks inside
one continuous session. Spelling remains the source of learning progress; arcade
performance has its own score.

## Modes

| Mode | Experience |
| --- | --- |
| Spelling practice | Existing pack preview, falling words, review and summary. No arcade loading or energy requirement. |
| Spelling adventure | Select a pack and game, practise five words to charge energy, play, recharge through spelling, then continue the same game. |

An untimed spelling presentation is a later extension. Adventure spelling uses
the existing gentle presentation initially, with the existing audio and help.

## First adventure experience

1. Choose the child profile, spelling pack and Space Shooter.
2. Offer the existing word preview, then load the game.
3. Open with a free first flight: show "Your ship is ready!", a three-second
   launch countdown, then play.
4. Drain energy during active play. At zero, freeze the game and open the first
   spelling block with "Recharge your ship".
5. After five completed word attempts and their required correction reviews,
   award a full recharge.
6. After recharging, resume the same ship, enemies and score after a countdown.
7. After the fourth play interval (the opening flight plus three recharges),
   finish with the session summary.

Initial defaults: a free opening flight, five attempts per spelling block,
30 seconds per flight and four play intervals. This gives 15 spelling attempts
and up to two minutes of active arcade play. These are central configuration values, not game constants.
The session controller, rather than WordDrop's current ten-attempt regular-round
limit, defines adventure block boundaries.

## Spelling and recharge rules

- Use the existing word-selection and repetition rules within the chosen pack.
- A completed or missed word counts as one attempt. A repeated word can count as
  another attempt; the UI must say "Word 3 of 5", not imply five distinct words.
- A correction review belongs to its original attempt and does not advance the
  block counter or count as an independent clean attempt.
- A miss on the fifth attempt completes its correction review before charging.
- Completing a block grants the full recharge regardless of first-attempt accuracy.
  A difficult word must not indefinitely prevent access to play.
- Retain existing correction, replay and help behaviour. Difficult words remain
  eligible for later repetition and summary suggestions.
- Show progress towards charging throughout spelling. Energy is granted at block
  completion; partial blocks cannot be cashed in for extra play in the first version.
- Skipping a preview does not count as practising a word.
- Exiting mid-block saves actual attempts and ends the session without granting
  a recharge. Restarting begins a new session.

## Energy and game health

Energy represents the remaining active play allowance: 100% equals 30 seconds at
the default configuration. The app owns it and displays one persistent bar with
a readable time label. Colour is supplementary, not the only indicator.

Energy drains only while the controller is in active play. Loading, countdowns,
spelling, pause screens and hidden tabs do not consume it. A hit does not drain
energy, and shooting does not spend it. Health belongs to the arcade game.

The first shooter integration uses a preset easy solo configuration and automatic
respawn after death, retaining the remaining energy allowance. Respawn transitions
pause the allowance. No extra spelling is assigned for being hit or losing a ship.
The normal recharge transition preserves world state; death may reset the ship as
needed by the game's respawn rules.

Energy cannot be stockpiled above one full bar or transferred between profiles or
sessions. There are no purchases, lives granted by accuracy, or accuracy penalties
on recharge in this version.

## Controls and transitions

- Show the selected child's identity and shared pause/exit controls.
- Bypass the shooter's standalone mode, loadout, restart and multiplayer menus.
- Only the current activity receives input. Clear held movement/fire keys whenever
  play pauses so a ship cannot drift or fire when returning from spelling.
- Pause both game simulation and game audio before starting spelling audio.
- After countdowns, restore focus to the correct game or spelling input surface.
- Pause on tab hiding or window focus loss. Returning requires an explicit resume;
  it must not start shooting immediately.
- Preserve the shooter canvas aspect ratio and support the existing keyboard and
  touch controls. The shell must not cover essential game controls.

## Completion and records

The final summary prioritises words practised, progress and suggested practice.
Arcade score and active play time appear separately. Offer existing targeted word
practice and a return to the pack menu. Targeted practice does not silently start
another arcade interval.

Store actual spelling attempts using the current learning semantics. Record the
overall session mode, game ID, configuration, spelling block boundaries, active
spelling time, active game time and completion reason. Arcade points never update
word mastery, clean-attempt counts or repetition scheduling.

Reload recovery initially retains saved learning records but does not promise to
restore the live shooter world. A reload ends any recovered unfinished session as
interrupted, with no duplicate attempts or remaining energy carried forward.

## Acceptance criteria

- Existing spelling-only sessions work without requesting shooter assets.
- Five attempts, including misses and correction reviews, grant exactly one recharge.
- Preview and correction inputs cannot inflate independent clean-attempt counts.
- Sixty seconds of active play exhaust a default bar; pauses and hidden time do not.
- Recharge freezes and resumes the same world without losing score or held-key safety.
- Death permits continued play within the remaining allowance without extra spelling.
- The third game interval ends in one summary with learning and arcade results separated.
- Switching profiles ends the old session and prevents its callbacks changing the new one.
- Exiting, reloading and retrying do not duplicate saved attempts or recharge grants.

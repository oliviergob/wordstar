# WordDrop UX review and redesign proposal

28 November 2026 · Design review

**Implementation decision.** Keep the falling-word game for every spelling round. The untimed game and guided letter choices described below were explored and withdrawn. The navigation changes apply to the existing game.

**Make the first successful action spelling a letter.** Today a child can identify their profile and still need help choosing a year, understanding a pack title, deciding what “adventure” means and finding the first pack. Once play starts, the screen gives more space to the falling object than to the letters the child must tap. I would redesign Home and the first spelling round together. A simpler menu alone would get children to the harder interaction faster.

This is a design review of the current working tree, informed by the project’s mobile captures of Home, spelling, flight and the summary. The review follows the child-facing WordDrop experience, including the embedded shooter, pack content, audio, profile management and recovery. The captures include test data. The usability risks below are observations and hypotheses, pending sessions with children. The working audience is primary-school children, including independent readers and children who need an adult to read a prompt.

## From choosing a name to spelling a word

| Moment | What a child encounters today | Proposed experience |
| --- | --- | --- |
| Choose a player | “Who is playing?” is a clear question. Profiles are distinguished by written name and year information. | Keep the question. Pair each name with a stable, distinct picture the child can recognise on a shared tablet. Carry that pair into Home. Keep switching one tap away. |
| Find something to play | In the 390 × 844 menu capture, Settings, Records, year controls, Switch user and mode selection all precede the first pack. The pack title appears dark against blue. A child with no matching year can reach a list with no built-in packs. | Put one playable activity directly below the child's name. Choose the last available pack for a returning child, otherwise the first matching pack. Offer “Choose other words” underneath. If no pack matches, offer “Try a sample” using a clearly identified starter set. Keep year assignment with the adult. |
| Understand a pack | “Week 2 - Adding the prefix in-” and the raw label “year-4” describe the curriculum. The actual words and example sentences give a clearer idea of play. | Show “Words starting with **in**” and examples such as “inactive · incorrect”. Keep the week and curriculum title in the adult pack list. Give pack buttons explicit text colours in each theme. |
| Preview | “Meet your words” already speaks words and highlights their spelling patterns. The sequence advances automatically, and both exits are labelled as skips. | Present one card with “Hear again”, “Next word” and a prominent “Start spelling”. Let the child linger on a difficult word. Returning players can go straight into play. |
| Spell | The portrait canvas shows the falling cue, danger line, score, combo, input strip and keyboard. On the captured phone the 62 × 44 canvas-unit key is roughly 32 × 23 CSS pixels. Reading the cue and entering the answer require looking at opposite ends of the display. | Start new players in untimed practice. Put the cue, answer slots and input next to each other. Keep falling words as a selectable challenge for confident players. Remember that choice per profile. |
| Recover from a miss | Guided copying already gives the child another chance. Leaving the review requires tapping outside the keyboard twice. | Keep the correctly entered prefix visible. Cue one achievable action, such as “Look at **in**. Try the next letter.” Give the card visible “Hear again” and “Move on” buttons. Count the review with its original attempt. |

### What the first minute could feel like

On a shared tablet, a child taps their picture. Home shows **Practise my words**, with the pack name and two example words immediately below it. **Fly my ship** is a smaller, separate choice with the caption “Try five words, then fly.” Both use the displayed pack. “Choose other words” changes the pack for either activity.

On the first practice card the child sees **inactive**, with **in** underlined, and hears the word. The prompt says “Tap **i** to start.” Once they tap it, the first slot fills and the next slot gains an outline. The word stays still while they find the next letter. A short confirmation follows the last letter. The next turn invites them to spell independently, with **Show a clue** within reach. A guided first turn counts as supported practice in the learning record. A child who already knows the controls can start independently.

Use one persistent reading order on phone and desktop. Put round progress and Pause at the top, the word and its listening control in the centre, then the answer and input directly below. On a narrow phone, offer a few large letter choices for guided play and a native text field for full spelling. A ten-column keyboard cannot fit ten 44-pixel-wide keys on a 390-pixel screen. Keep physical typing available throughout. If pupils use the native keyboard, verify that the cue and answer stay visible as it opens and that suggestions do not supply the spelling.

## Make Adventure understandable between activities

The five-attempt recharge is worth preserving. A child can reach a flight after a difficult block, and the embedded game already provides automatic fire, a deliberate Launch action and a return to the same world on recharge. The current energy bar stays empty throughout spelling even as “Word 3 of 5” advances. The mobile capture also shows a shell Pause, a second canvas pause and a Finish button above the spelling field.

| State | What to show | Child's next action |
| --- | --- | --- |
| Spelling | “Word 3 of 5” with two filled steps and a distinct current step. Fill a step after the attempt and any correction. | Spell or use a clue. One Pause button opens “Keep playing” and “Finish for now”. |
| Ready for first flight | “Your ship is ready!” Show a short drag demonstration for touch or arrow keys for keyboard. Use the existing launch countdown. | “Launch my ship”. Allow a child using either input to discover the other. |
| Flying | A compact top row reads “Flight 1 of 3 · 42 seconds left”. Keep the ship and its movement area clear. Simplify the embedded HUD to the cues needed for this flight. | Steer. Give a gentle cue near the end and pause the world at zero. |
| Recharging | “Your ship is waiting. Try five more words to fly again.” Keep the same ship picture and flight count through the transition. | Begin the next word. On the final flight, go directly to the learning summary. |
| Game unavailable | “Your words are saved. Your ship couldn’t load.” Show the consequence of retrying if it starts a new ship. | “Try the ship again” or “Finish for now”. Keep the summary reachable offline when the session data is available. |

## Finish well and make returning easy

The current summary already offers recorded words, highlighted patterns and a short targeted round. In the mobile capture, the retry list fills most of the first screen. Home follows the expanded word list and four statistics. A child who has finished practising should be able to leave as easily as one who wants another go.

- Lead with one concrete accomplishment drawn from the session, such as “You practised five words.” Use actual attempts and distinct words accurately when a word repeats. For an early exit, use “Practice saved” after persistence succeeds. For zero attempts, offer a simple return home.
- Feature one word worth remembering. For example, show “caught”, underline **augh**, and offer “Hear it”. Put **Finish for today** and **Practise these words** immediately below it. When there are no words to revisit, offer another round as the secondary action.
- Fold the full word list and score into “See my round”. Put trends, calendar, streaks and the definition of a clean attempt in **Grown-ups → Learning progress**. The child’s **My words** view can show a small collection with replayable audio and a direct way to revisit a word.
- Keep volume, voice, clues and pace available from Pause. Move pack uploads, the optional GIF service key, backup, restore and reset to **Grown-ups**. Name the affected profile before a reset or restore. Closing settings during a round should return to Pause, where “Keep playing” gives the child control over restarting.

## Access and recovery across the journey

- **Zoom and focus.** The current viewport disables user scaling, and the letter keys and regular pause control are painted on canvas. Allow browser zoom. Give spelling an accessible input and real buttons for Pause, replay and hints. On a screen change, move focus to its heading or main action. Keep modal focus inside Pause or Settings, then restore it to the invoking control. Scope letter interception to active spelling so text fields and navigation work normally.
- **Readability and motion.** Use the strongest text contrast for the word, typed letters and next action in both themes. Pair colour with an underline, outline or text for pattern, error and progress states. Offer reduced motion for shake, particles and animated cues, respecting the device preference. Test long words such as “inaccurate” at enlarged text sizes and in landscape.
- **Sound and missing assets.** A child who misses the recording needs a replay control on the active word. If a clip fails, offer a visible word or a guided copy and track that assistance. When a picture gives an ambiguous clue, use the pack’s sentence with the target blanked for independent practice. Reserve the full sentence and answer for teaching or review.
- **Shared devices and interrupted play.** If profiles cannot load, show a Retry action and a short grown-up explanation. Keep an explicit profile choice on shared devices. On return from an interrupted adventure, say which practice was saved and offer a new flight session. Only offer offline activities whose pack and dependencies are available.

## Delivery order and decision criteria

| Priority | Deliverable | Check before moving on |
| --- | --- | --- |
| 1 · First playable round | Prototype the profile picker, simplified Home, untimed first card and one correction. Include missing-year, muted and returning-player paths. | On a phone and a laptop, a first-time player can reach a suitable word, enter a letter, recover from one mistake and finish without an adult pointing to a control. |
| 2 · Accessible play and completion | Build the responsive input, zoom and focus behaviour, reduced motion, child summary and grown-up tools. Keep existing pack IDs, per-profile history and targeted practice. | Complete a round by touch and by keyboard alone. With a screen reader, identify the prompt, hear or inspect a clue, enter an answer and exit. Verify that assisted practice is recorded accurately. |
| 3 · Adventure transitions | Add the five-step spelling indicator, compact flight header, controls demonstration and recovery states. | A player can explain how to earn a flight, steer, pause, return to spelling and leave with saved progress. Check the fifth-word miss, a hidden tab and a failed ship load. |

For a first formative test, recruit six children across an emerging-reader group and a more confident group, with caregiver permission. Use the current flow and prototype in alternating order. Ask “Can you play a word?”, “What can you do if you’re stuck?” and “How do you finish for today?” Watch where children tap, whether they ask for help and what they expect to happen next. Record first-letter time and adult prompts separately from spelling accuracy. A working prototype target is five of six starting independently within one minute. Investigate every blocked child, especially when an aggregate result hides a touch, reading or audio barrier.

## Project references

- Home, settings, summary and progress structure. [Screen markup](../index.html), [screen behaviour](../js/ui.js), [visual styles](../css/style.css)
- Word choice, first look, play and feedback. [Pack catalogue](../words/manifest.json), [sample prefix pack](../words/year-4/week-2.yaml), [preview](../js/round-preview.js), [game loop](../js/game.js), [canvas controls](../js/renderer.js), [keyboard input](../js/input.js)
- Session transitions, saved learning and offline behaviour. [Adventure controller](../js/adventure.js), [embedded shooter](../games/polished-arcade-shooter/src/embedded.ts), [records](../js/records.js), [service worker](../service-worker.js)

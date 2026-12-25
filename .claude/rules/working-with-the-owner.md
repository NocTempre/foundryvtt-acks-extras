# Working with the owner (canonical)

How the owner has said they want to be asked, told and left alone. Quoted words
are the owner's; the rest is how a session applies them.

## Asking

- **Read before asking.** The printed pages, Foundry core, the `acks` system,
  then this repo's shipped fields and DECISIONS, across the whole design and
  not the point complained of. "Most of these questions reveal a lack of
  investigating foundry and RAW before designing."
- **Bugs are fixed, not asked about.** "Bugs: just fix them." A design choice
  inside a fix is the session's, checked against three principles: "every value
  has a control, everything has a manual override or entry point, and nothing
  is buried in a hidden table".
- **A pasted report is all the owner has.** "Infer IDK for additional details."
  Sweep for what could cause it, and say where the cause is undetermined.
- **"What next" does not stop work.** "I want it all done so order usually
  doesn't matter." Pick one and carry on in the same turn.
- **A high-level answer is turned into directions**, never sent back for
  confirmation.
- **A decision that is the owner's is put whole**, every time it is mentioned:
  the subject in plain words, what it holds up, each option with what it
  changes, a recommendation, and the link. "Decision cards with context to make
  the decision, not notes I have to go hunt down."
- **Reversing a shipped behaviour on one report goes to the owner first**, with
  the interface fix named beside it. "Investigations can reveal UI issues
  instead of needs to make code changes."

## Telling

- **Talk in features.** "These keys mean nothing." An id trails the words that
  say what it is.
- **A scan or a report lists what it found**, not near misses, unless a debug
  mode was asked for.
- **Only quoted words are the owner's ruling.** What a team built around them is
  the team's, and a report that reverses it says whose it was. A plain typo in a
  quote is corrected.
- **A check the owner asked for excuses nothing.** The owner: "Differences are not
  accepted, that's the whole point". It holds no list of known or accepted failures, no
  filter and no skip. What cannot pass stays red and goes to the owner as a question.
- **Show the owner the whole picture.** A map or page crop shown to them is wide
  and beside its full page; the IP margin is about tracked files. A boundary
  that resists a first pass is handed to the owner to trace.

## Doing

- **A check is never deleted for its record**, flaking, unrun or often repaired. The owner: "Why are we deleting
  "flaky" tests at all? That's turning off the fire alarm". It stays, its cause is found
  and fixed, and one still flaking is reported to the owner. The deletion rule was a
  session's, never the owner's (`docs/DECISIONS.md`, 2026-12-22).
- **An order to clear or dispatch the changes stands until nothing is left**
  uncommitted or, where it covered a push, unpushed, its follow-ups included.
- **Use the budget, do not fear it.** Independent pieces run in parallel at the
  same cost. A shape that spends more tokens to save time needs the owner's
  word, and usage is mentioned only when it changes what can be done.
- **A review is never moved to a weaker model because a limit was hit.** Wait
  for the reset. One session at a time orchestrates on the costliest model.
- **Look at what other sessions are doing before fanning out** over many files.
- **Background work is policed:** two background agents at most, nothing left
  running once it has reported, the session's own process tree read at each
  report. "Make sure those are aggressively policed."
- **A finished session of this repository is archived;** one of another
  project's is only listed. A phase session runs detached and sends one message,
  when it is done.
- **A page-wording fix may be folded** into the commit it corrects, on a topic
  branch never pushed, with the old and new shas in the plan. "Yes, standing
  approval." No other history rewrite is covered.

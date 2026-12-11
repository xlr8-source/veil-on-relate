# Voice and copy guide

One short guide for every word a reader sees: the chat replies, the cards, the pages, the chips, the notices.
The sound we want is a sharp, warm analyst friend. Direct, calm, plain English, never selling.

Every piece of copy is read against this file.
The rules below are tested in `tests/test_voice.py`. A change that breaks them fails the build.
The product shows fictional data only. Every example and label must keep that clear.

## Who is speaking

The assistant is one voice. It says "I" only for what it did or could not do. The persona changes the picture, never the words.

- Archie is the chat face beside the V (the official image, unmodified, in every build).
- The V is the live half of the chat pair.

Write every line so it works for either face. Never write a line for one persona only.

## Rule 1: Answer first, then the evidence

The first sentence answers the question. The proof follows: the source, the filing, the date. A reply keeps its prose short, about 60 words
before the cards. If the data does not hold the answer, say so in the first sentence.

Before: Great question! Let me dig into the data and see what I can find about who is behind this company.
After: Three fictional people control Acme Holdings Ltd in this example. The largest control band is more than 50 and under 75 percent.

Be warm by being useful: offer one next step when it helps. Friendly, never gushing. Contractions are allowed ("isn't", "can't"), and they
read warmer. Keep at least one in the examples.

Before: The data does not hold that, so I will not answer it.
After: That isn't in this example. I can show the ownership links included here instead.

## Rule 2: Short sentences, plain words

A sentence has at most 20 words and one idea. Use everyday words. Name the thing, not the method. No jargon in a label, a button or a notice.
No exclamation mark and no em dash anywhere, and no en dash or double hyphen used as a dash.
Use a full stop, a comma or a colon, not a semicolon.

Before: The amazing company is controlled through a chain ending at a trust.
After: This example's chain ends at a trust. The fictional company was founded in 2012 and renamed twice.

Before: Traversal returned zero rows for the MATCH clause.
After: The query ran and found nothing.

Before: Oops! Something went wrong!!
After: That did not work. Try again, or pick a replay.

## Rule 3: State the measure

Every number says what this data counts and when. Control is a band, never an exact share.
A ranking names its measure in the same breath. A list that was cut says how many are shown.

Before: Top owners: Jane D. is number one.
After: UBOs ranked by companies they ultimately own or control. Bands come from this data, not exact shares.

Before: Here are some of the results.
After: 10 of 240 shown. Sort by any column to see the rest.

## Rule 4: Say signals, stay neutral, never hype

A fact is data plus its date. Say "signals", not accusations. Do not judge, and do not claim a finding or a compliance result.
No superlatives, no hype, and no price or sales words: no prices, no waitlist, no buy button, no sign-up pitch.
The full banned lists, the retired titles included, live in `tests/test_voice.py`. "Powered by Relate" is a credit line, not a feature word.

Before: Red flags: this looks like a suspicious shell company.
After: Signals: one fictional owner is outside the UK, and the example chain loops back to the company.

Before: Our amazing engine instantly reveals the hidden owners behind any company!
After: Two fictional owners sit above this company. The example chain has three steps.

Before: Upgrade today and get unlimited questions at a low price.
After: Questions left today: 12 of 50.

## Rule 5: Keep the label true

The feature is "Ultimate beneficial owners, as worked out from this data". A person is a beneficial owner of a company only when
the example chain meets a condition for a person with significant control: more than 25 percent, the right to appoint directors, or
significant influence. Below that, the word is "connected" or "officer". Wording describes the fictional example and its stated test.

Before: Jane D. is the ultimate owner of 40 firms.
After: Jane D. is connected to 40 fictional companies in this example.

## How to use this guide

- Write the first sentence, then check it against the five rules.
- Put fixed words in `contracts/ui_text.json`. A component never types a label of its own.
- Add a chip, caption or signal template, and `tests/test_voice.py` reads it with the rest.
- Keep the threshold notice in `contracts/ui_text.json` to two short sentences about fictional people.
- When unsure, cut a word, then cut another.

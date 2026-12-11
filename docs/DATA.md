# The data and the privacy rule

## Source and licence

Every company, person and holding in this project is invented. The graph mirrors patterns found in public ownership registers, but contains no source records and connects to no register. Country names and company-number prefix formats are public reference lists.

## The data notice

The notice is kept word for word in `contracts/ui_text.json` under `data_label.long`:

> Every company, person and holding here is invented. The world is built to mirror patterns found in public ownership registers: long chains, loops, offshore holders, nominee officers and formation agents. Any likeness to a real company or person is chance.

## What is shown about a person

A person is shown by one first name and the first letter of the last name, for example “Jane D.”. If a name cannot be split safely, the display is exactly “Name not shown”. The full name is never the fallback. A person with a protected identity reads “Protected person”. Companies and other legal entities that own a company keep their full name.

A person row may contain only an id, display, kind, nationality, country of residence, reach id and not-ranked flag. Nationality and residence must come from the closed country list; free text is dropped. Titles, middle names, addresses and dates of birth are never shipped. `ubograph verify-public` rejects any additional field and does not print its value.

## Following a person across companies

A person can link across companies only through an opaque, invented `reach` id. Without one, a person belongs to exactly one company. Reach ids connect rows only inside this invented graph; they are not derived from an external identifier. No register officer or PSC identifier, private-person URL, or person-to-person link appears in a public snapshot. `verify-public` rejects planted identifiers and paths.

## Ultimate beneficial owners and rankings

The label “Ultimate beneficial owner” is worked out from the control links and the stated test. A person is labelled this way only when the links show more than 25 percent of shares or votes, the right to appoint or remove most directors, or significant influence or control. Below that, the person is “Connected”; a director or secretary link is labelled “Officer”. Companies and other legal entities are never called people or beneficial owners. The label is calculated and is not stored in the data.

Rankings follow the stated control test. They are not a verified finding and do not imply wrongdoing.

## The 100-company threshold

A fictional person linked to more than 100 companies is not ranked. The person still appears on each company with the neutral label “Connected” and the notice: “Fictional people linked to over 100 companies appear on each company. They stand for formation or nominee services, not beneficial owners.” A person linked to exactly 100 companies remains rankable. The snapshot carries `not_ranked: true`; every ranking checks this flag, and `verify-public` checks that it agrees with the links.

## Corrections and takedown

If a name here matches a real company or person, report it privately. We will review it. The private report link is GitHub private vulnerability reporting on the repository (`{repo_url}/security/advisories/new`), never a public issue. No personal address is published.

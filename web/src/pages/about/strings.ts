import { PRODUCT_NAME } from '../../contracts/product';

export const A = {
  world: {
    kicker: 'Invented data',
    title: 'About the data',
    detail: [
      'The demo uses real countries and nationalities. The people, companies, registration numbers and holdings are invented.',
      'A program uses short word lists and a fixed seed to generate the demo.',
      'It connects to no register and uses no company or ownership records.',
      'The data is free to use for any purpose, under the Creative Commons Zero licence.',
    ],
  },
  tiles: { companies: 'Companies', people: 'People', entities: 'Entities', holdings: 'Holdings' },
  patterns: {
    title: 'The patterns it mirrors',
    items: [
      ['Long chains', 'Control passes through several companies before it reaches the company you are looking at.'],
      ['Loops', 'A chain of holdings leads back to a company already in the chain.'],
      ['Offshore holders', 'A holder is registered in a different country from the company it controls.'],
      ['Nominee officers', 'A person serves as an officer on behalf of someone else.'],
      ['Formation agents', 'They stand for formation or nominee services, not beneficial owners.'],
    ],
    insights: 'See ownership and officer patterns on Insights',
  },
  download: {
    title: 'Download the Relate file',
    size: '{mb} MB, {bytes} bytes',
    sha: 'SHA-256',
    open: 'Open it with the Relate CLI.',
    where: 'From the folder that holds the file',
    verify: `The README links to “Verify ${PRODUCT_NAME} from the terminal” in AGENTS.md.`,
  },
  byod: {
    title: 'Bring your own data',
    detail: 'Your file needs these labels, properties and link types. The starter file has them all, with a few invented rows.',
    properties: 'Properties',
    from: 'From',
    to: 'To',
    size: '{bytes} bytes',
    pack: 'Build the pack and print its file name.',
    open: 'Upload your .rl file',
    back: 'Back to the demo',
    switchData: 'Choose {open} to use your file. Choose {back} to return.',
    privacy: 'The file is read in this tab. Nothing leaves your machine.',
  },
  disclosure: {
    title: 'How it was built',
    contest: 'This app was built during the contest.',
    origins: "The idea, the name and the ownership know-how come from the author's earlier project. No code or data from it is in this repository.",
    tools: 'AI agents helped write it. The full account is in',
  },
} as const;

// Entry for graphBuild.test.ts only: what a page that renders the graph panel would ship. Never imported by the app.
import { h, render } from 'preact';
import { GraphPanel } from '../GraphPanel';

render(h(GraphPanel, { data: null }), document.body);

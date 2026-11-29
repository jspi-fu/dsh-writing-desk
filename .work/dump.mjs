import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MigrationStep } from '../client/settings.jsx'
const oldHost = { found: true, total: 25, media: 19, samples: 25, scheduled: 9, published: 4, angles: 8, people: 4, styles: 15 }
const html = renderToStaticMarkup(React.createElement(MigrationStep, { migration: oldHost, includeSamples: false, onBack: () => {}, onDone: () => {} }))
console.log(html.replace(/></g, '>\n<'))

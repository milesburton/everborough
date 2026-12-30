// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://milesburton.com',
  base: '/everborough/docs',
  integrations: [
    starlight({
      title: 'Everborough docs',
      description: 'How the evolving city works, and how to change it.',
      favicon: '/favicon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/milesburton/everborough' }],
      locales: { root: { label: 'English', lang: 'en-GB' } },
      sidebar: [
        { label: 'Overview', slug: 'index' },
        {
          label: 'Guides',
          items: [
            { label: 'Exploring the city', slug: 'guides/exploring' },
            { label: 'Building the city', slug: 'guides/building' },
            { label: 'Developing', slug: 'guides/developing' },
            { label: 'Adding art', slug: 'guides/art' },
            { label: 'Hosting', slug: 'guides/hosting' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'Architecture', slug: 'reference/architecture' },
            { label: 'Simulation rules', slug: 'reference/simulation' },
            { label: 'Maps', slug: 'reference/maps' },
            { label: 'Power, water and refuse', slug: 'reference/utilities' },
            { label: 'Life on the streets', slug: 'reference/streets' },
            { label: 'The story', slug: 'reference/story' },
            { label: 'Weather', slug: 'reference/weather' },
            { label: 'Extreme weather and the grid', slug: 'reference/extremes' },
            { label: 'Disasters and services', slug: 'reference/disasters' },
            { label: 'Goals', slug: 'reference/goals' },
            { label: 'Saves', slug: 'reference/saves' },
            { label: 'Credits and licences', slug: 'reference/credits' },
            { label: 'Roadmap', slug: 'reference/roadmap' },
          ],
        },
        {
          label: 'Decisions',
          items: [
            { label: 'Commands drive the city', slug: 'decisions/commands' },
            { label: 'Static, with no backend', slug: 'decisions/static' },
            { label: 'Eras, from village to wilderness', slug: 'decisions/eras' },
          ],
        },
      ],
    }),
  ],
});

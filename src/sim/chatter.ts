import { hash, pick } from './random.ts';
import type { CityState, Era } from './types.ts';

/** Small, silly things that happen in each era. They are never needed to play. */
const CHATTER: Readonly<Record<Era, readonly string[]>> = {
  village: [
    'The village fete has been rained off. Everyone agrees it was the best one yet.',
    'A lost cat has been found. It says it was never lost.',
    'Two neighbours have stopped speaking over a hedge. The hedge declined to comment.',
    'The parish council met to choose a date for the next meeting.',
  ],
  town: [
    'Residents have formed a committee to look into the number of committees.',
    'The new roundabout has divided opinion, and traffic.',
    'A shop selling only candles has opened next to a shop selling only soap.',
    'The town clock is four minutes slow. The town has agreed to be four minutes late.',
  ],
  city: [
    'A survey finds that nine in ten people think there are too many people.',
    'Rents are up. So is the number of cafes explaining why.',
    'A man has queued for an hour without asking what for.',
    'Everyone is working from home, except the people who built the homes.',
    'The rush hour now lasts three hours. A name change is being considered.',
  ],
  clean: [
    'You can see the hills from the high street. Several people asked who put them there.',
    'The last factory chimney is now a listed building. Nobody can say why.',
    'Bees have returned to the park, and have complained about the noise.',
    'Electric cars are so quiet that people have started talking to each other.',
  ],
  launch: [
    'A telescope shop has sold out. Its owner says business is looking up.',
    'People keep asking what is out there. "More car parks, probably," says one resident.',
    'The launch site is on budget. An inquiry has been opened.',
    'Schoolchildren were asked what they would take with them. Most said the dog.',
  ],
  departure: [
    'A family has left the keys under the mat, just in case.',
    'The library has waived all fines. Three thousand books came back in a day.',
    'The last bus ran on time. There was nobody there to see it.',
    'Somebody has watered all the plants on the high street, one last time.',
    'Neighbours who had not spoken for years over a hedge were seen sharing a flask.',
  ],
  wild: [
    'A fox has been asleep in the town hall for a week. No complaints have been received.',
    'Grass has come up through the car park. It has not paid.',
    'It rained all morning. Nobody mentioned it.',
    'Deer were seen crossing at the lights.',
    'The hedge that two neighbours once argued over is now forty feet wide.',
  ],
};

const EVERY = 170;

/** Something to raise a smile, now and then. */
export const chatterToday = ({ seed, day, era }: CityState): string | undefined =>
  day % EVERY === 0 ? pick(CHATTER[era], hash(seed, day, 921)) : undefined;

/**
 * The captain's log: things to find and do that no mission points at. Pure logic, kept between visits.
 */
import type { PlaceId } from './layout';

export type DiscoveryId =
  | PlaceId
  | 'dolphins' | 'kraken' | 'tamer' | 'storm' | 'night' | 'race' | 'gunner' | 'bottles' | 'photo' | 'crown';

export interface Discovery {
  id: DiscoveryId;
  title: string;
  /** Shown while it is still unknown. */
  hint: string;
  /** Shown once found. */
  text: string;
}

export const DISCOVERIES: readonly Discovery[] = [
  { id: 'pura', title: 'Pura Segara', hint: 'Bells ring from a lonely rock in the north-west.', text: 'A sea temple on its own rock, with a five-tiered meru and torches that burn all night.' },
  { id: 'wreck', title: 'The broken ship', hint: 'Far to the east, something did not make it past the reef.', text: 'Only the ribs are left. Whoever sailed her left a chest behind.' },
  { id: 'jukung', title: 'Jukung fleet', hint: 'Small lanterns bob in the south-east after dark.', text: 'Outrigger boats with bright sails, the way fishermen in Bali go out to sea.' },
  { id: 'whale', title: 'The old whale', hint: 'Look for a spout on the western side.', text: 'A humpback that circles the western sea. It dives when you come too close.' },
  { id: 'dolphins', title: 'Dolphin escort', hint: 'Sail fast across open water and see who joins.', text: 'A pod of three came alongside to race the bow wave.' },
  { id: 'kraken', title: 'Something below', hint: 'A whirlpool turns in the north-east.', text: 'You woke the Kraken and lived to write it down.' },
  { id: 'tamer', title: 'Kraken tamer', hint: 'Big trouble calls for cannons. Three hits should do.', text: 'Three cannonballs, and it sank back to where it came from.' },
  { id: 'storm', title: 'Through the storm', hint: 'Touch the storm wall, then turn around in time.', text: 'You sailed into the dark clouds at the edge of the map and came back out.' },
  { id: 'night', title: 'Sea of stars', hint: 'Sail at night and look at your wake.', text: 'Plankton lights up wherever the water is stirred, so the ship draws a glowing line.' },
  { id: 'race', title: 'Checkered flag', hint: 'Finish any race.', text: 'All gates, in order, back to the start.' },
  { id: 'gunner', title: 'Sharp shooter', hint: 'Barrels float around. Hit five of them.', text: 'Five barrels blown to splinters. Good aim.' },
  { id: 'bottles', title: 'Bottle post', hint: 'Bottles drift between the islands. Read them all.', text: 'Every message found and read.' },
  { id: 'photo', title: 'Postcard', hint: 'Take a photo with P.', text: 'One for the album.' },
  { id: 'crown', title: 'King of Banyuning', hint: 'Open every treasure buoy.', text: 'Every treasure found. The golden crown is yours.' },
];

export const BARRELS_NEEDED = 5;

interface Saved {
  found: DiscoveryId[];
  bottles: string[];
  barrels: number;
}

const STORE = 'banyuning:log';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

export class CaptainLog {
  private found = new Set<DiscoveryId>();
  private read = new Set<string>();
  barrels = 0;

  constructor(private readonly bottleIds: readonly string[], private readonly store: Store | null) {
    try {
      const saved = JSON.parse(store?.getItem(STORE) ?? '{}') as Partial<Saved>;
      // Ids from an older version of the game are dropped.
      for (const id of saved.found ?? []) if (DISCOVERIES.some((d) => d.id === id)) this.found.add(id);
      for (const id of saved.bottles ?? []) if (bottleIds.includes(id)) this.read.add(id);
      this.barrels = Number(saved.barrels) || 0;
    } catch {
      /* unreadable or blocked storage: start a new log */
    }
  }

  get count() {
    return this.found.size;
  }
  get total() {
    return DISCOVERIES.length;
  }
  has(id: DiscoveryId) {
    return this.found.has(id);
  }
  hasRead(bottle: string) {
    return this.read.has(bottle);
  }
  get bottlesRead() {
    return this.read.size;
  }

  /** Writes a discovery down. Returns it when it is new, else null. */
  find(id: DiscoveryId): Discovery | null {
    if (this.found.has(id)) return null;
    this.found.add(id);
    this.save();
    return DISCOVERIES.find((d) => d.id === id)!;
  }

  /** Returns the 'bottles' discovery when this was the last one. */
  readBottle(id: string): Discovery | null {
    if (!this.bottleIds.includes(id)) return null;
    this.read.add(id);
    this.save();
    return this.read.size === this.bottleIds.length ? this.find('bottles') : null;
  }

  /** Returns the 'gunner' discovery with the fifth barrel. */
  hitBarrel(): Discovery | null {
    this.barrels++;
    this.save();
    return this.barrels >= BARRELS_NEEDED ? this.find('gunner') : null;
  }

  private save() {
    try {
      this.store?.setItem(STORE, JSON.stringify({ found: [...this.found], bottles: [...this.read], barrels: this.barrels } satisfies Saved));
    } catch {
      /* storage full or blocked: the log lasts for this visit */
    }
  }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { readPlayers, UNNAMED, type Player } from '../model/players.ts';
import { FIRST_PLAYER } from '../model/puzzle.ts';
import { readPref, writePref } from './prefs.ts';

/** Undefined when the server can't say now, or has no names yet. */
export async function fetchPlayers(fetcher: typeof fetch = fetch): Promise<Player[] | undefined> {
  try {
    const response = await fetcher('/api/players', { redirect: 'manual', cache: 'no-store' });
    return response.ok ? readPlayers(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

/** Who can play, and who was chosen last on this device. */
export function usePlayers(online: boolean): {
  players: Player[];
  player: string;
  choose: (id: string) => void;
} {
  const [players, setPlayers] = useState(() => readPlayers(readPref('players', null)) ?? UNNAMED);
  const [chosen, setChosen] = useState(() => readPref<unknown>('player', FIRST_PLAYER));
  const known = useRef(false);
  useEffect(() => {
    // Once each time the app is opened, as soon as there is a connection.
    if (!online || known.current) return;
    void fetchPlayers().then((found) => {
      if (!found) return;
      known.current = true;
      setPlayers(found);
      writePref('players', found);
    });
  }, [online]);
  return {
    players,
    player: players.find(({ id }) => id === chosen)?.id ?? FIRST_PLAYER,
    choose: useCallback((id: string) => {
      setChosen(id);
      writePref('player', id);
    }, []),
  };
}

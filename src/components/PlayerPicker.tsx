import type { Player } from '../model/players.ts';

/** Who is playing. On a phone only the first letter shows, because the header is full. */
export function PlayerPicker(props: {
  players: Player[];
  player: string;
  disabled: boolean;
  onChoose: (id: string) => void;
}) {
  const current = props.players.find(({ id }) => id === props.player)?.name ?? '';
  // "Player 1" and "Player 2" would both be a P.
  const short = /\d+$/.exec(current)?.[0] ?? [...current][0]?.toUpperCase();
  return (
    <span className="player-picker" title={`Playing: ${current}`}>
      <span className="player-initial" aria-hidden="true">
        <span>{short}</span>
        <svg viewBox="0 0 10 10" width="8" height="8" className="player-caret">
          <path
            d="M2 3.5L5 6.8L8 3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <select
        aria-label="Who is playing"
        value={props.player}
        disabled={props.disabled}
        onChange={(event) => props.onChoose(event.target.value)}
      >
        {props.players.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </span>
  );
}

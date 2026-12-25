import type { ReactNode } from 'react';
import { snap } from '../lib/feedback.ts';
import { changeSettings, resetSettings, useSettings, type Settings } from '../lib/settings.ts';
import { ModelChoice } from './ReadPage.tsx';
import { Sheet } from './Sheet.tsx';

type KeyOf<Kind> = {
  [Key in keyof Settings]: Settings[Key] extends Kind ? Key : never;
}[keyof Settings];

function Check(props: { name: KeyOf<boolean>; label: string; hint?: string; off?: boolean }) {
  const now = useSettings();
  return (
    <label className={`setting ${props.off ? 'opacity-50' : ''}`}>
      <span>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="toggle"
        checked={now[props.name]}
        disabled={props.off}
        onChange={(event) => changeSettings({ [props.name]: event.target.checked })}
      />
    </label>
  );
}

function Pick<Key extends Exclude<KeyOf<string>, 'model'>>(props: {
  name: Key;
  label: string;
  options: [Settings[Key], string][];
}) {
  const now = useSettings();
  return (
    <label className="setting">
      <span>{props.label}</span>
      <select
        className="field"
        value={now[props.name]}
        onChange={(event) => changeSettings({ [props.name]: event.target.value })}
      >
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Slide(props: { name: KeyOf<number>; label: string; off?: boolean; onDone?: () => void }) {
  const now = useSettings();
  const value = now[props.name];
  return (
    <label className={`setting ${props.off ? 'opacity-50' : ''}`}>
      <span>{props.label}</span>
      <span className="slider-wrap">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          disabled={props.off}
          onChange={(event) => changeSettings({ [props.name]: Number(event.target.value) })}
          onPointerUp={props.onDone}
          onKeyUp={props.onDone}
        />
        <span className="slider-value" aria-hidden="true">
          {value}
        </span>
      </span>
    </label>
  );
}

const Group = (props: { title: string; children: ReactNode }) => (
  <section className="settings-group">
    <h3 className="settings-heading">{props.title}</h3>
    <div className="settings-card">{props.children}</div>
  </section>
);

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const now = useSettings();
  return (
    <Sheet title="Settings" size="medium" onClose={onClose}>
      <p className="text-sm text-(--text-muted)">These choices stay on this device.</p>
      <Group title="Look">
        <Pick
          name="theme"
          label="Theme"
          options={[
            ['device', 'Match device'],
            ['light', 'Light'],
            ['dark', 'Dark'],
          ]}
        />
        <Check name="lineNumbers" label="Row and column numbers" />
        <Slide name="labelSize" label="Room names" />
        <Slide name="objectSize" label="Objects" />
        <Slide name="wallSize" label="Walls" />
        <Slide name="xSize" label="X marks" />
        <Slide name="texture" label="Floor texture" />
        <Slide name="shadow" label="Shadows" />
      </Group>
      <Group title="Playing">
        <Pick
          name="style"
          label="Start with"
          options={[
            ['person', 'Person first'],
            ['squares', 'Squares first'],
          ]}
        />
        <Pick
          name="peopleAs"
          label="People"
          options={[
            ['cards', 'Portrait cards'],
            ['list', 'Compact list'],
          ]}
        />
        <Pick
          name="placedAs"
          label="Placed people"
          options={[
            ['portrait', 'Portrait with initial'],
            ['letter', 'Large initial'],
          ]}
        />
        <Pick
          name="struckAs"
          label="Struck out initials"
          options={[
            ['struck', 'Show struck through'],
            ['hidden', 'Hide'],
          ]}
        />
        <Check name="shade" label="Shade the row and column of placed people" />
        <Check
          name="shadeObjects"
          label="Shade over objects too"
          hint="Objects where nobody can be"
          off={!now.shade}
        />
        <Check name="xOnObjects" label="Allow X on objects" hint="On squares where nobody can be" />
        <Check name="symbols" label="Symbols tool" hint="Triangle, circle, square and star" />
        <Check name="holdToStrike" label="Hold a person to strike them off the list" />
        <Check name="timer" label="Timer" />
      </Group>
      <Group title="Clues">
        <Check
          name="clueWords"
          label="Explain clue words"
          hint="Point at an underlined word, or tap it on a touch screen"
        />
        <Check name="plainDirections" label="Say above and below instead of north and south" />
        <Check
          name="largerClues"
          label="Larger clue text"
          hint="Point at a clue, or hold it on a touch screen"
        />
        <p className="mt-1 text-sm text-(--text-muted)">Light up what a clue names</p>
        <Check name="lightRooms" label="Rooms" />
        <Check name="lightObjects" label="Objects" />
        <Check name="lightPeople" label="People" />
        <Check name="lightLines" label="Rows and columns" />
        <Check name="lightTerms" label="Corners, doors, windows and water" />
      </Group>
      <Group title="Building">
        <Check name="guides" label="Guides and size labels" />
        <ModelChoice />
      </Group>
      <Group title="Sound and movement">
        <Check name="sound" label="Sound" />
        <Slide name="volume" label="Volume" off={!now.sound} onDone={snap} />
        <Check name="vibration" label="Vibration" hint="iPhones don’t support it in web apps" />
        <Check name="animations" label="Animations" />
        <Pick
          name="opening"
          label="Opening a new case"
          options={[
            ['pop', 'Pop'],
            ['falling', 'Falling blocks'],
            ['none', 'None'],
          ]}
        />
      </Group>
      <Group title="Boards list">
        <Check name="envelopes" label="New cases come in an envelope" />
        <Check name="hideFinishedMarks" label="Hide the marks on finished boards" />
      </Group>
      <button className="button self-start px-3" onClick={resetSettings}>
        Use the original settings
      </button>
    </Sheet>
  );
}

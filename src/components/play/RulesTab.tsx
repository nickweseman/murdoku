import { useState } from 'react';
import type { Rule } from '../../model/attempt.ts';
import { fillSquares, strikeElsewhere, targetSquares } from '../../model/play.ts';
import {
  RULE_CHOICES,
  ruleFits,
  ruleSentence,
  targetName,
  toggleTarget,
} from '../../model/rules.ts';
import { Icon } from '../Icon.tsx';
import type { PlayContext } from './context.ts';

/** Rules the player writes about people and places. Saving one changes no marks. */
export function RulesTab({ context }: { context: PlayContext }) {
  const { puzzle, attempt, step, picking, targets, setTargets, setPicking } = context;
  const { rules } = attempt.board;
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string>();
  const capital = (sentence: string) => sentence.charAt(0).toUpperCase() + sentence.slice(1);

  const stop = () => {
    setPicking(false);
    setTargets([]);
    setText('');
    setEditing(undefined);
  };
  const save = (type: Rule['type']) => {
    const wording = text.trim();
    const old = rules.find((rule) => rule.id === editing);
    const rule: Rule = {
      id: old?.id ?? crypto.randomUUID(),
      type,
      targets,
      ...(type === 'custom' && { text: wording }),
      tickedOff: old?.tickedOff ?? false,
      enabled: old?.enabled ?? true,
    };
    step(
      (board) => ({
        ...board,
        rules: old ? board.rules.map((r) => (r.id === rule.id ? rule : r)) : [...board.rules, rule],
      }),
      `${old ? 'Changed' : 'Added'} a rule: ${capital(ruleSentence(puzzle, rule))}`,
    );
    stop();
    context.showRule(rule.id);
  };
  const set = (rule: Rule, fields: Partial<Rule>, verb: string) =>
    step(
      (board) => ({
        ...board,
        rules: board.rules.map((r) => (r.id === rule.id ? { ...r, ...fields } : r)),
      }),
      `${verb} a rule: ${capital(ruleSentence(puzzle, rule))}`,
    );

  return (
    <>
      {picking ? (
        <section className="flex flex-col gap-3 rounded-xl border border-(--accent) p-3">
          <p>Tap people in the row or list, room names, and beside rows or columns.</p>
          <div className="chips">
            {targets.length === 0 && <span className="text-(--text-muted)">Nothing chosen</span>}
            {targets.map((target) => (
              <button
                key={JSON.stringify(target)}
                className="chip"
                aria-label={`Leave out ${targetName(puzzle, target)}`}
                onClick={() => setTargets(toggleTarget(targets, target))}
              >
                {capital(targetName(puzzle, target))} ✕
              </button>
            ))}
          </div>
          <div className="chips" role="group" aria-label="Kind of rule">
            {RULE_CHOICES.filter(({ type }) => type !== 'custom').map(({ type, label }) => (
              <button
                key={type}
                className="button px-3"
                disabled={!ruleFits(type, targets)}
                onClick={() => save(type)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              className="field min-w-0 flex-1"
              placeholder="Or in your own words"
              aria-label="Rule in your own words"
              maxLength={500}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && text.trim() && save('custom')}
            />
            <button className="button px-3" disabled={!text.trim()} onClick={() => save('custom')}>
              Save
            </button>
          </div>
          <button className="button px-3" onClick={stop}>
            Cancel
          </button>
        </section>
      ) : (
        <button className="button primary self-start px-3" onClick={() => setPicking(true)}>
          <Icon name="plus" size={18} /> New rule
        </button>
      )}
      {rules.length === 0 && !picking && (
        <p className="text-(--text-muted)">
          Choose people and places, then say what you know about them. A rule never changes a mark.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {rules.map((rule) => {
          const open = context.shownRule === rule.id;
          const places = rule.targets.flatMap((target) => targetSquares(puzzle, target));
          const people = rule.targets.flatMap((target) =>
            target.kind === 'person' ? (context.owners.get(target.personId) ?? []) : [],
          );
          const markable = rule.type === 'in-one-of' && places.length > 0;
          return (
            <li key={rule.id} className="rule" data-open={open} data-off={!rule.enabled}>
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-3 h-5 w-5 flex-none"
                  aria-label="Tick off"
                  checked={rule.tickedOff}
                  onChange={() =>
                    set(
                      rule,
                      { tickedOff: !rule.tickedOff },
                      rule.tickedOff ? 'Unticked' : 'Ticked off',
                    )
                  }
                />
                <button
                  className={`min-h-11 flex-1 text-left ${rule.tickedOff ? 'line-through opacity-60' : ''}`}
                  aria-expanded={open}
                  onClick={() => context.showRule(open ? undefined : rule.id)}
                >
                  {capital(ruleSentence(puzzle, rule))}
                </button>
              </div>
              {open && (
                <div className="chips">
                  <button
                    className="chip"
                    onClick={() => {
                      setEditing(rule.id);
                      setTargets(rule.targets);
                      setText(rule.text ?? '');
                      setPicking(true);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="chip"
                    onClick={() =>
                      set(
                        rule,
                        { enabled: !rule.enabled },
                        rule.enabled ? 'Turned off' : 'Turned on',
                      )
                    }
                  >
                    {rule.enabled ? 'Turn off' : 'Turn on'}
                  </button>
                  <button
                    className="chip"
                    onClick={() => {
                      context.showRule(undefined);
                      step(
                        (board) => ({
                          ...board,
                          rules: board.rules.filter((r) => r.id !== rule.id),
                        }),
                        `Deleted a rule: ${capital(ruleSentence(puzzle, rule))}`,
                      );
                    }}
                  >
                    Delete
                  </button>
                  {markable &&
                    people.map(({ id, name, mark }) => (
                      <span key={id} className="contents">
                        <button
                          className="chip"
                          onClick={() =>
                            step(
                              (board) => fillSquares(board, places, id).board,
                              `Added ${name} to the squares of a rule`,
                            )
                          }
                        >
                          Add {mark} there
                        </button>
                        <button
                          className="chip"
                          onClick={() =>
                            step(
                              (board) => strikeElsewhere(board, puzzle, places, id).board,
                              `Struck out ${name} outside the squares of a rule`,
                            )
                          }
                        >
                          Strike {mark} elsewhere
                        </button>
                      </span>
                    ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

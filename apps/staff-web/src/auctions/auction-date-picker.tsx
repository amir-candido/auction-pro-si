import { useId, useState } from 'react';
import { FormField, SpaceBetween } from '@cloudscape-design/components';
import { auctionTimeChoices, formatAuctionTime } from './auction-datetime.ts';

export function AuctionDatePicker({
  label,
  value,
  timeZone,
  disabled,
  onChange,
  onInvalid,
}: {
  label: string;
  value: string | null;
  timeZone: string | null;
  disabled: boolean;
  onChange: (value: string | null) => void;
  onInvalid: (invalid: boolean) => void;
}) {
  const id = useId();
  let validZone = false;
  try {
    if (timeZone) {
      new Intl.DateTimeFormat('en', { timeZone });
      validZone = true;
    }
  } catch {
    /* The time zone field remains editable. */
  }
  const [local, setLocal] = useState(() =>
    value && validZone ? formatAuctionTime(value, timeZone!) : '',
  );
  const [choices, setChoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  function change(next: string) {
    setLocal(next);
    setSelected('');
    if (!next) {
      setChoices([]);
      setError('');
      onInvalid(false);
      onChange(null);
      return;
    }
    const options = auctionTimeChoices(next, timeZone!);
    setChoices(options);
    if (options.length === 1) {
      setError('');
      onInvalid(false);
      onChange(options[0]);
    } else {
      setError(
        options.length
          ? 'Choose which occurrence of this repeated time you mean.'
          : 'This local time does not exist in the selected time zone.',
      );
      onInvalid(true);
    }
  }
  return (
    <FormField
      label={label}
      controlId={id}
      description={
        validZone
          ? `Time zone: ${timeZone}`
          : 'Enter a valid auction time zone to select a date and time.'
      }
      errorText={error}
    >
      <SpaceBetween size="xs">
        <input
          id={id}
          className="prototype-datetime"
          type="datetime-local"
          step="1"
          disabled={disabled || !validZone}
          value={local}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker?.();
            } catch {
              // The field remains editable if the browser cannot open its picker.
            }
          }}
          onChange={(event) => change(event.target.value)}
        />
        {choices.length > 1 && (
          <select
            aria-label={`${label} occurrence`}
            value={selected}
            disabled={disabled}
            onChange={(event) => {
              const choice = event.target.value;
              setSelected(choice);
              if (choice) {
                setError('');
                onInvalid(false);
                onChange(choice);
              } else {
                onInvalid(true);
              }
            }}
          >
            <option value="">Select occurrence</option>
            {choices.map((choice) => (
              <option key={choice} value={choice}>
                {new Date(choice).toLocaleString('en-CA', {
                  timeZone: timeZone!,
                  timeZoneName: 'longOffset',
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </option>
            ))}
          </select>
        )}
      </SpaceBetween>
    </FormField>
  );
}

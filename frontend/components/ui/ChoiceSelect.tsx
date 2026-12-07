"use client";

import { useMemo, useState, type JSX } from "react";

import type { OptionGroup } from "@/lib/staffOptions";

const OTHER = "__other__";

interface ChoiceSelectProps {
  value: string;
  onChange: (value: string) => void;
  groups: OptionGroup[];
  placeholder: string;
  otherPlaceholder: string;
  className: string;
  ariaLabel?: string;
}

/**
 * A dropdown of suggested values with an "Other" choice that opens a text box, so a value
 * that is not in the list (including one saved before the list existed) still fits.
 */
export const ChoiceSelect = ({
  value,
  onChange,
  groups,
  placeholder,
  otherPlaceholder,
  className,
  ariaLabel
}: ChoiceSelectProps): JSX.Element => {
  const listed = useMemo(() => new Set(groups.flatMap((group) => group.options)), [groups]);
  const [custom, setCustom] = useState(() => value !== "" && !listed.has(value));
  // Focus the text box only when the person picks "Other", not when a saved value opens it.
  const [pickedOther, setPickedOther] = useState(false);

  return (
    <div className="space-y-2">
      <select
        aria-label={ariaLabel}
        value={custom ? OTHER : value}
        onChange={(e) => {
          const next = e.target.value;
          setCustom(next === OTHER);
          setPickedOther(next === OTHER);
          onChange(next === OTHER ? "" : next);
        }}
        className={className}
      >
        <option value="">{placeholder}</option>
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </optgroup>
        ))}
        <option value={OTHER}>Other (type it)</option>
      </select>
      {custom && (
        <input
          aria-label={ariaLabel ? `${ariaLabel} (other)` : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={otherPlaceholder}
          maxLength={100}
          autoFocus={pickedOther}
          className={className}
        />
      )}
    </div>
  );
};

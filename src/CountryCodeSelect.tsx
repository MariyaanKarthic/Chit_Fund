import { Select } from './Dropdown';
import { COUNTRIES } from './countryCodes';

/** Searchable country calling code picker, e.g. "+91 India". */
export default function CountryCodeSelect({ value, onChange, label = 'Country code' }: { value: string; onChange: (code: string) => void; label?: string }) {
  return (
    <Select
      variant="field"
      label={label}
      layout="list"
      searchable
      className="cc-select"
      options={COUNTRIES.map((c) => ({ value: c.code, label: `+${c.code}`, hint: c.name }))}
      value={value}
      onChange={onChange}
    />
  );
}

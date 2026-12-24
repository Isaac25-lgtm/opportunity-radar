import { CURRENCIES, currencyName } from '../../shared/currency';
import { useMoney } from '../lib/money';
import { SelectInput, useToast } from './ui';

const names = CURRENCIES.map((code) => ({ value: code, label: `${code} · ${currencyName(code)}` }));

/** Where amounts are shown: automatic by country, or any currency the person picks. Saved at once. */
export function CurrencyPicker({ hint, className }: { hint?: string; className?: string }) {
  const { currency, automatic, source, country, rates, choose } = useMoney();
  const toast = useToast();
  // Without today's rates there is nothing to choose between.
  if (Object.keys(rates).length < 2) return null;
  return (
    <SelectInput
      label="Show amounts in"
      hint={hint}
      className={className}
      value={source === 'chosen' ? currency : ''}
      onChange={(e) => {
        const v = e.target.value || null;
        choose(v).then(
          () => toast(`Amounts are now shown in ${v ?? automatic}`),
          () => toast('Could not save your currency. Please try again.', 'bad'),
        );
      }}
      options={[
        { value: '', label: `Automatic (${automatic}${country ? `, ${country}` : ''})` },
        ...names.filter((o) => rates[o.value]),
      ]}
    />
  );
}

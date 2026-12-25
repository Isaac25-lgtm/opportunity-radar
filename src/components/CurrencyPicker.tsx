import { CURRENCIES, currencyName } from '../../shared/currency';
import { useMoney } from '../lib/money';
import { SelectInput, useToast } from './ui';

/**
 * Prices are in US dollars. Visitors see only those; members also see the currency of the country in their profile.
 * Anyone can pick another. Saved at once.
 */
export function CurrencyPicker({ hint, className }: { hint?: string; className?: string }) {
  const { currency, automatic, source, country, rates, choose } = useMoney();
  const toast = useToast();
  const local = automatic !== 'USD';
  // Without today's rates there is nothing to choose between.
  if (Object.keys(rates).length < 2) return null;
  return (
    <SelectInput
      label="Currency"
      hint={hint}
      className={className}
      value={source !== 'chosen' && local ? '' : currency}
      onChange={(e) => {
        const v = e.target.value || automatic;
        choose(v === automatic ? null : v).then(
          () => toast(v === 'USD' ? 'Amounts are shown in US dollars' : `Amounts are now also shown in ${v}`),
          () => toast('Could not save your currency. Please try again.', 'bad'),
        );
      }}
      options={[
        ...(local ? [{ value: '', label: `US dollars and ${automatic} (${country})` }] : []),
        { value: 'USD', label: local ? 'US dollars only (USD)' : 'US dollars (USD)' },
        ...CURRENCIES.filter((c) => c !== 'USD' && c !== automatic && rates[c]).map((c) => ({
          value: c,
          label: `${c} · ${currencyName(c)}`,
        })),
      ]}
    />
  );
}

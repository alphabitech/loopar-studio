import { useForm, FormLayout } from '@loopar/form';
import type definition from '../repair.def.ts';

export default function RepairForm() {
  const { getValue } = useForm<typeof definition>();

  return <FormLayout status={{ label: String(getValue('status') ?? ''), color: getValue('status') === 'Delivered' ? 'green' : 'blue' }} />;
}

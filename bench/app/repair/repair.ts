import { BaseDocument, loopar } from 'loopar';
import type definition from './repair.def.ts';

export default interface Repair extends FieldsOf<typeof definition> {}
declare global { interface LooparDocuments extends Record<(typeof definition)["name"], Repair> {} }

export default class Repair extends BaseDocument {
  constructor(props) {
    super(props);
  }

  async beforeSave() {
    if (Number(this.labor) < 0) loopar.throw('Labor can not be negative.');
  }
}

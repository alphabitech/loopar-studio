import { BaseDocument } from 'loopar';
import type definition from './repair-part.def.ts';

export default interface RepairPart extends FieldsOf<typeof definition> {}
declare global { interface LooparDocuments extends Record<(typeof definition)["name"], RepairPart> {} }

export default class RepairPart extends BaseDocument {
  constructor(props) {
    super(props);
  }
}

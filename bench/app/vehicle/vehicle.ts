import { BaseDocument } from 'loopar';
import type definition from './vehicle.def.ts';

export default interface Vehicle extends FieldsOf<typeof definition> {}
declare global { interface LooparDocuments extends Record<(typeof definition)["name"], Vehicle> {} }

export default class Vehicle extends BaseDocument {
  constructor(props) {
    super(props);
  }
}

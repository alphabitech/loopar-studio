export default defineEntity({
  name: "Vehicle",
  module: "workshop",
  is_single: 0,
  is_child: 0,
  data_kind: "master",
  title_fields: "name",
  search_fields: "name,owner_name",
  enable_history: 1,
  doc_structure: [
    { node: "vh_name", element: INPUT, data: { name: "name", label: "Plate", required: 1, unique: 1, in_list_view: 1, searchable: 1 } },
    { node: "vh_owner", element: INPUT, data: { name: "owner_name", label: "Owner", required: 1, in_list_view: 1, searchable: 1 } },
    { node: "vh_phone", element: INPUT, data: { name: "phone", label: "Phone", format: "phone" } },
    { node: "vh_model", element: INPUT, data: { name: "model", label: "Model", in_list_view: 1 } },
  ],
});

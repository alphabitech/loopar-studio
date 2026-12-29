export default defineEntity({
  name: "Repair Part",
  module: "workshop",
  is_child: 1,
  doc_structure: [
    { node: "pt_pid", element: INPUT, data: { name: "parent_id", label: "Parent ID", format: "int", hidden: 1 } },
    { node: "pt_pdoc", element: INPUT, data: { name: "parent_document", label: "Parent document", hidden: 1 } },
    { node: "pt_name", element: INPUT, data: { name: "name", label: "Name", required: 1, unique: 1, hidden: 1 } },
    { node: "pt_part", element: INPUT, data: { name: "part", label: "Part", required: 1, in_list_view: 1 } },
    { node: "pt_qty", element: INPUT, data: { name: "quantity", label: "Quantity", format: "decimal", default_value: "1", in_list_view: 1 } },
    { node: "pt_price", element: INPUT, data: { name: "price", label: "Price", format: "currency", in_list_view: 1 } },
    { node: "pt_amount", element: INPUT, data: { name: "amount", label: "Amount", format: "currency", formula: "round(quantity * price, 2)", in_list_view: 1 } },
  ],
});

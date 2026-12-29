export default defineEntity({
  name: "Repair",
  module: "workshop",
  is_single: 0,
  is_child: 0,
  data_kind: "transaction",
  naming_series: "RP-.#####",
  title_fields: "vehicle",
  search_fields: "vehicle,problem",
  enable_history: 1,
  doc_structure: [
    { node: "rp_name", element: INPUT, data: { name: "name", label: "Name", required: 1, unique: 1, hidden: 1, write_policy: "create_only" } },
    {
      node: "rp_row",
      element: ROW,
      data: { layout: "[50,50]" },
      elements: [
        {
          node: "rp_col1",
          element: COL,
          data: {},
          elements: [
            { node: "rp_vehicle", element: CONNECTION, data: { name: "vehicle", label: "Vehicle", options: "Vehicle", required: 1, in_list_view: 1, searchable: 1 } },
            { node: "rp_problem", element: TEXTAREA, data: { name: "problem", label: "Problem", required: 1 } },
          ],
        },
        {
          node: "rp_col2",
          element: COL,
          data: {},
          elements: [
            { node: "rp_status", element: SELECT, data: { name: "status", label: "Status", options: "Waiting\nIn progress\nFinished\nDelivered", default_value: "Waiting", in_list_view: 1 } },
            { node: "rp_received", element: DATE, data: { name: "received_on", label: "Received on", required: 1, in_list_view: 1 } },
            { node: "rp_delivered", element: DATE, data: { name: "delivered_on", label: "Delivered on", write_policy: "readonly" } },
          ],
        },
      ],
    },
    { node: "rp_parts", element: FORM_TABLE, data: { name: "parts", label: "Parts", options: "Repair Part" } },
    { node: "rp_labor", element: INPUT, data: { name: "labor", label: "Labor", format: "currency", default_value: "0" } },
    { node: "rp_total", element: INPUT, data: { name: "total", label: "Total", format: "currency", formula: "round(sum(parts.amount) + labor, 2)", in_list_view: 1 } },
  ],
});

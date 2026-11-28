import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { DataTable, type Column } from "./DataTable";

type Row = { id: number; name: string; age: number };

const ROWS: Row[] = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, name: `Person ${String(i + 1).padStart(2, "0")}`, age: 60 - i }));
const COLUMNS: Column<Row>[] = [
  { id: "name", header: "Name", value: (r) => r.name, cell: (r) => r.name },
  { id: "age", header: "Age", value: (r) => r.age, searchable: false, cell: (r) => r.age },
];

const bodyRows = () => within(screen.getAllByRole("rowgroup")[1]!).getAllByRole("row");

function renderTable(props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  return render(
    <MemoryRouter>
      <DataTable rows={ROWS} columns={COLUMNS} rowKey={(r) => r.id} itemLabel={["person", "people"]} {...props} />
    </MemoryRouter>,
  );
}

describe("DataTable (team feedback, Nov 2026)", () => {
  it("shows 10 rows at first, numbered, and pages through the rest", async () => {
    renderTable();
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText(/Showing/).textContent).toMatch(/1–10 of 25 people/);
    await userEvent.click(screen.getByRole("button", { name: "3" }));
    expect(bodyRows()).toHaveLength(5);
    // Numbers continue across pages.
    expect(within(bodyRows()[0]!).getAllByRole("cell")[0]!.textContent).toBe("21");
  });

  it("can show every row at once", async () => {
    renderTable();
    await userEvent.selectOptions(screen.getByRole("combobox"), "All");
    expect(bodyRows()).toHaveLength(25);
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("searches and sorts", async () => {
    renderTable();
    // Youngest first: Person 25 is 36.
    await userEvent.click(screen.getByRole("button", { name: /Age/ }));
    expect(within(bodyRows()[0]!).getAllByRole("cell")[1]!.textContent).toBe("Person 25");
    // Every word must match.
    await userEvent.type(screen.getByRole("searchbox"), "person 07");
    expect(bodyRows()).toHaveLength(1);
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "nobody");
    expect(screen.getByText("No people match “nobody”.")).toBeInTheDocument();
  });

  it("prints every row that matches, not just the page on screen", async () => {
    const print = vi.fn();
    let sheet = "";
    const append = document.body.appendChild.bind(document.body);
    const spy = vi.spyOn(document.body, "appendChild").mockImplementation((node) => {
      const out = append(node);
      if (node instanceof HTMLIFrameElement) {
        Object.defineProperty(node.contentWindow!, "print", { value: () => {
          sheet = node.contentDocument!.body.innerHTML;
          print();
        } });
      }
      return out;
    });
    renderTable({ title: "People" });
    await userEvent.type(screen.getByRole("searchbox"), "person 2");
    await userEvent.click(screen.getByRole("button", { name: /Print/ }));
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce(), { timeout: 3000 });
    spy.mockRestore();
    // Person 02, 12 and 20–25: 8 rows, though the page shows only 10 at a time.
    expect(sheet.match(/<tr>/g)).toHaveLength(1 + 8);
    expect(sheet).toContain("Search: “person 2”");
  });

  it("server mode shows the page it is given and asks for others", async () => {
    function Server() {
      const [page, setPage] = useState(1);
      const [size, setSize] = useState(10);
      const rows = ROWS.slice((page - 1) * size, page * size);
      return (
        <DataTable
          rows={rows}
          columns={COLUMNS}
          rowKey={(r) => r.id}
          itemLabel={["person", "people"]}
          server={{ page, pageSize: size, total: ROWS.length, onPage: setPage, onPageSize: setSize, maxPageSize: 100 }}
        />
      );
    }
    render(
      <MemoryRouter>
        <Server />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(within(bodyRows()[0]!).getAllByRole("cell")[0]!.textContent).toBe("11");
    await userEvent.selectOptions(screen.getByRole("combobox"), "All");
    expect(bodyRows()).toHaveLength(25);
  });
});

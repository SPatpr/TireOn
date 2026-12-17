// =============================================================
// AxleConfigurator – a közös kerék-típus kapcsoló
//
// A kérés: EGY gombbal lehessen az ÖSSZES tengelyt egyesre vagy ikerre
// állítani. Tengelyenként eltérő kiosztás nem adható meg (FIX-32).
// =============================================================

import { act, create } from "react-test-renderer";
import { Text } from "react-native";

import AxleConfigurator from "../components/AxleConfigurator";

const cfg = (...w) => w.map((x) => ({ wheels_per_side: x }));

// A react-test-renderer React 19 alatt elavultnak jelöli magát – a teszt
// szempontjából ez zaj, nem hiba.
beforeAll(() => jest.spyOn(console, "error").mockImplementation(() => {}));
afterAll(() => console.error.mockRestore());

function render(value) {
  const onChange = jest.fn();
  let tree;
  act(() => {
    tree = create(<AxleConfigurator value={value} onChange={onChange} />);
  });
  return { root: tree.root, onChange, tree };
}

// Az a nyomható elem, amelyik a megadott szöveget tartalmazza
const pressableWithText = (root, text) =>
  root.findAll(
    (n) =>
      typeof n.props?.onPress === "function" &&
      n.findAll((c) => c.type === Text && c.props.children === text).length > 0,
  );

const texts = (root) =>
  root.findAllByType(Text).map((t) => [].concat(t.props.children).join(""));

describe("egy gomb az összes tengelyre", () => {
  it("az Iker gomb MINDEN tengelyt ikerre állít", () => {
    const { root, onChange } = render(cfg(1, 1, 1));
    const [ikerBtn] = pressableWithText(root, "oldalanként 2 kerék");
    act(() => ikerBtn.props.onPress());
    expect(onChange).toHaveBeenCalledWith(cfg(2, 2, 2));
  });

  it("az Egyes gomb MINDEN tengelyt egyesre állít", () => {
    const { root, onChange } = render(cfg(2, 2));
    const [egyesBtn] = pressableWithText(root, "oldalanként 1 kerék");
    act(() => egyesBtn.props.onPress());
    expect(onChange).toHaveBeenCalledWith(cfg(1, 1));
  });

  it("vegyes kiosztást is egységesít egyetlen nyomással", () => {
    const { root, onChange } = render(cfg(2, 1, 2));
    const [ikerBtn] = pressableWithText(root, "oldalanként 2 kerék");
    act(() => ikerBtn.props.onPress());
    expect(onChange).toHaveBeenCalledWith(cfg(2, 2, 2));
  });
});

describe("a tengelyenkénti beállítás megszűnt", () => {
  it.each([[cfg(1, 1, 1)], [cfg(2, 1)]])("nincs lenyitó, nincs tengelyenkénti sor: %j", (value) => {
    const all = texts(render(value).root);
    expect(all).not.toContain("Tengelyenkénti beállítás");
    expect(all).not.toContain("1. tengely");
    expect(all.some((t) => t.startsWith("Vegyes kiosztás"))).toBe(false);
  });
});

describe("az új tengely a meglévők típusát örökli", () => {
  it("ikerkerekes pótkocsin a + is ikertengelyt ad", () => {
    const { root, onChange } = render(cfg(2, 2));
    const plus = root.findAll(
      (n) => typeof n.props?.onPress === "function" &&
        n.findAll((c) => c.props?.name === "plus").length > 0,
    )[0];
    act(() => plus.props.onPress());
    expect(onChange).toHaveBeenCalledWith(cfg(2, 2, 2));
  });
});

describe("összes kerék kijelzése", () => {
  it("a tengelyek × kerekek szerint számol", () => {
    expect(texts(render(cfg(1, 1, 1)).root)).toContain("Összesen 6 kerék");
    expect(texts(render(cfg(2, 2, 2)).root)).toContain("Összesen 12 kerék");
  });
});

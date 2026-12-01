// Compile-time checks for `.extend(shape)`. This file is only typechecked
// (npm run test:types); it is not executed.
import { t, useProps, type GetProps, type ReactiveValue, type StripBrands } from "../src";

type IsAny<T> = boolean extends (T extends never ? true : false) ? true : false;
declare function assertNotAny<T>(...args: IsAny<T> extends true ? [never] : []): void;

type Eq<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
declare function assertEq<A, B>(...args: Eq<A, B> extends true ? [] : [never]): void;

// a function extended with keys is both callable and carries the keys
const toggleable = t.function().extend({ toggle: t.function() });
type Toggleable = StripBrands<typeof toggleable>;
assertNotAny<Toggleable>();
declare const fn: Toggleable;
fn();
fn.toggle();
// @ts-expect-error unknown key
fn.other;
// @ts-expect-error a plain function lacks the `toggle` key
const ko1: Toggleable = () => {};

// a signal extended with keys keeps its reactive value type
const toggleSignal = t.signal(t.boolean()).extend({ toggle: t.function<[], void>() });
type ToggleSignal = StripBrands<typeof toggleSignal>;
declare const sig: ToggleSignal;
assertEq<ReturnType<typeof sig>, boolean>();
const asSignal: ReactiveValue<boolean> = sig;
void asSignal;
sig.toggle();

// optional keys of the extension may be omitted, others are required
const withOptional = t.instanceOf(Date).extend({ label: t.string(), extra: t.number().optional() });
type WithOptional = StripBrands<typeof withOptional>;
assertEq<WithOptional["label"], string>();
assertEq<WithOptional["extra"], number | undefined>();
declare const date: Date;
const ok1: WithOptional = Object.assign(date, { label: "x" });
// @ts-expect-error label is required
const ko2: WithOptional = date;

// toShape() returns the extension shape, merged with the shape of the base
const extendedObject = t.object({ a: t.string() }).extend({ b: t.number() });
const extendedShape = extendedObject.toShape();
assertEq<StripBrands<typeof extendedShape.a>, string>();
assertEq<StripBrands<typeof extendedShape.b>, number>();
assertEq<StripBrands<typeof extendedObject>["a"], string>();
assertEq<StripBrands<typeof extendedObject>["b"], number>();
// extending twice accumulates the keys
const twice = t.function().extend({ a: t.string() }).extend({ b: t.number() });
const twiceShape = twice.toShape();
assertEq<StripBrands<typeof twiceShape.a>, string>();
assertEq<StripBrands<typeof twiceShape.b>, number>();
declare const twiceValue: StripBrands<typeof twice>;
twiceValue();
assertEq<typeof twiceValue.a, string>();
assertEq<typeof twiceValue.b, number>();

// an extended type composes with .optional() and works as a prop type
class Comp {
  props = useProps({
    onToggle: t.function().extend({ toggle: t.function() }),
    maybe: t.function().extend({ toggle: t.function() }).optional(),
  });
}
declare const comp: Comp;
comp.props.onToggle();
comp.props.onToggle.toggle();
comp.props.maybe?.toggle();
type ParentProps = GetProps<Comp>;
const okProps: ParentProps = { onToggle: Object.assign(() => {}, { toggle: () => {} }) };
// @ts-expect-error onToggle lacks the `toggle` key
const koProps: ParentProps = { onToggle: () => {} };

void [ok1, ko1, ko2, okProps, koProps];

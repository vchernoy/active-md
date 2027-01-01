/** An element the reader edits an input with. A fieldset is a group of radio buttons or of checkboxes. */
export type Control = HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement;

export const isSelect = (input: Control): input is HTMLSelectElement => input.tagName === 'SELECT';

/** A checkbox group (#86) is a fieldset too, but edits an array input; it is never a numeric control. */
export const isCheckboxGroup = (el: Element): el is HTMLFieldSetElement => el.tagName === 'FIELDSET' && el.classList.contains('active-input-checkbox');
export const isRadioGroup = (input: Control): input is HTMLFieldSetElement => input.tagName === 'FIELDSET' && !isCheckboxGroup(input);

/** A control that chooses several members of an array input. */
export type ArrayControl = HTMLFieldSetElement | HTMLSelectElement;

export const radioOptions = (group: HTMLFieldSetElement) => [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

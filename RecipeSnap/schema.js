/* RecipeSnap – the JSON schema the model must follow, and a small validator for it.
   Works in the popup, the benchmark page and Node (for tests). */
(function (root) {
  const RECIPE_SCHEMA = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'RecipeExtraction',
    type: 'object',
    additionalProperties: false,
    required: ['is_recipe', 'name', 'servings', 'prep_minutes', 'cook_minutes', 'total_minutes', 'ingredients', 'steps'],
    properties: {
      is_recipe: { type: 'boolean', description: 'false if the page text contains no recipe' },
      name: { type: 'string', description: 'Recipe title, or "" when is_recipe is false' },
      servings: { type: ['integer', 'null'], minimum: 1, description: 'Number of servings, null if not stated' },
      prep_minutes: { type: ['integer', 'null'], minimum: 0 },
      cook_minutes: { type: ['integer', 'null'], minimum: 0 },
      total_minutes: { type: ['integer', 'null'], minimum: 0 },
      ingredients: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'One ingredient line each, with quantity and unit as written, e.g. "2 cups flour"'
      },
      steps: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'One instruction step each, in order, without numbering'
      }
    }
  };

  function typeOf(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'array';
    if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
    return typeof v;
  }

  function matchesType(v, t) {
    const actual = typeOf(v);
    return actual === t || (t === 'number' && actual === 'integer');
  }

  /** Validate `value` against `schema` (the subset used above). Returns a list of error strings. */
  function validate(value, schema = RECIPE_SCHEMA, path = '$') {
    const errors = [];
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((t) => matchesType(value, t))) {
        errors.push(`${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`);
        return errors;
      }
    }
    if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: must be one of ${JSON.stringify(schema.enum)}`);
    if (typeof value === 'number' && schema.minimum != null && value < schema.minimum) errors.push(`${path}: must be >= ${schema.minimum}, got ${value}`);
    if (typeof value === 'string' && schema.minLength != null && value.trim().length < schema.minLength) errors.push(`${path}: must not be empty`);

    if (typeOf(value) === 'object') {
      const props = schema.properties || {};
      for (const key of schema.required || []) {
        if (!(key in value)) errors.push(`${path}: missing required property "${key}"`);
      }
      for (const [key, v] of Object.entries(value)) {
        if (props[key]) errors.push(...validate(v, props[key], `${path}.${key}`));
        else if (schema.additionalProperties === false) errors.push(`${path}: unexpected property "${key}"`);
      }
    }
    if (Array.isArray(value) && schema.items) {
      value.forEach((item, i) => errors.push(...validate(item, schema.items, `${path}[${i}]`)));
    }
    return errors;
  }

  /** Rules that JSON Schema can't express neatly but a correct answer must meet. */
  function semanticErrors(obj) {
    const errs = [];
    if (obj.is_recipe) {
      if (!obj.name.trim()) errs.push('$.name: must not be empty when is_recipe is true');
      if (!obj.ingredients.length) errs.push('$.ingredients: must have at least 1 item when is_recipe is true');
      if (!obj.steps.length) errs.push('$.steps: must have at least 1 item when is_recipe is true');
    }
    return errs;
  }

  /** Parse a raw model reply and validate it. Returns { ok, data, errors }. */
  function parseAndValidate(raw) {
    let text = String(raw || '').trim();
    // Tolerate a ```json fence, but nothing else around the object.
    const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fence) text = fence[1];
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { ok: false, data: null, jsonOk: false, errors: [`Reply is not valid JSON: ${e.message}`] };
    }
    const errors = validate(data);
    if (!errors.length) errors.push(...semanticErrors(data));
    return { ok: errors.length === 0, data, jsonOk: true, errors };
  }

  const api = { RECIPE_SCHEMA, validate, parseAndValidate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RecipeSchema = api;
})(typeof window !== 'undefined' ? window : globalThis);

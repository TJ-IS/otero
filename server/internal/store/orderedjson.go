package store

import (
	"bytes"
	"encoding/json"
)

// OrderedObject is a JSON object that preserves insertion order.
//
// The Node server aggregates item fields with json_object_agg() and serialises
// the result verbatim, so field order follows the order PostgreSQL produced.
// Go's map[string]string would re-sort keys alphabetically and break the
// byte-identical contract, hence this type.
type OrderedObject struct {
	keys   []string
	values map[string]string
}

// NewOrderedObject builds an empty OrderedObject.
func NewOrderedObject() *OrderedObject {
	return &OrderedObject{values: map[string]string{}}
}

// Set appends (or updates in place) a key.
func (o *OrderedObject) Set(key, value string) {
	if o.values == nil {
		o.values = map[string]string{}
	}
	if _, exists := o.values[key]; !exists {
		o.keys = append(o.keys, key)
	}
	o.values[key] = value
}

// Len reports the number of keys.
func (o *OrderedObject) Len() int { return len(o.keys) }

// Get returns the value for a key.
func (o *OrderedObject) Get(key string) (string, bool) {
	v, ok := o.values[key]
	return v, ok
}

// Delete removes a key while preserving the order of the remaining keys.
func (o *OrderedObject) Delete(key string) {
	if _, ok := o.values[key]; !ok {
		return
	}
	delete(o.values, key)
	for i, k := range o.keys {
		if k == key {
			o.keys = append(o.keys[:i], o.keys[i+1:]...)
			break
		}
	}
}

// Keys returns the insertion-ordered key list.
func (o *OrderedObject) Keys() []string {
	out := make([]string, len(o.keys))
	copy(out, o.keys)
	return out
}

// MarshalJSON writes keys in insertion order.
func (o *OrderedObject) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	buf.WriteByte('{')
	for i, k := range o.keys {
		if i > 0 {
			buf.WriteByte(',')
		}
		kb, err := marshalNoEscape(k)
		if err != nil {
			return nil, err
		}
		buf.Write(kb)
		buf.WriteByte(':')
		vb, err := marshalNoEscape(o.values[k])
		if err != nil {
			return nil, err
		}
		buf.Write(vb)
	}
	buf.WriteByte('}')
	return buf.Bytes(), nil
}

// UnmarshalJSON reads a JSON object in document order.
func (o *OrderedObject) UnmarshalJSON(data []byte) error {
	o.keys = nil
	o.values = map[string]string{}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()

	tok, err := dec.Token()
	if err != nil {
		return err
	}
	if tok == nil {
		return nil
	}
	if d, ok := tok.(json.Delim); !ok || d != '{' {
		// Not an object (e.g. null); leave empty.
		return nil
	}
	for dec.More() {
		keyTok, err := dec.Token()
		if err != nil {
			return err
		}
		key := keyTok.(string)

		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			return err
		}
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			// Coerce non-strings (defensive; values are TEXT in this schema).
			s = string(raw)
		}
		o.Set(key, s)
	}
	_, err = dec.Token() // closing '}'
	return err
}

// marshalNoEscape marshals without HTML escaping, matching JSON.stringify.
func marshalNoEscape(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n")), nil
}

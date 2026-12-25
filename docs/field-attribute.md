# Field attribute

Use the field attribute for fields with no text of their own, or for images and links whose URL does not match a field.

The tag and Blade directive output ` data-better-live-preview-field="<handle>"` in Live Preview and nothing elsewhere.

## Usage

```antlers
<ul class="team"{{ blp:members }}>{{ members }}<li>...</li>{{ /members }}</ul>
```

```blade
<ul class="team" @blp('members')>
```

HTML or headless frontends:

```jsx
<div className="testimonials" data-better-live-preview-field="testimonials">
    ...
</div>
```

## Aliases

- Antlers: `{{ blp:members }}`, `{{ editable:members }}`, `{{ better_live_preview:members }}`
- Blade: `@blp('members')`, `@editable('members')`, `@betterLivePreview('members')`

Existing `blp` or `editable` tags and directives on your site or from other addons take precedence. Use `better_live_preview` or `@betterLivePreview` if they conflict.

## Computed handles and full paths

```antlers
{{ blp :handle="..." }}
```

```blade
@blp($expression)
```

In sets that render no text of their own, pass a dot-separated path with each set's row `id` (for example inside a `{{ page_builder }}` loop):

```antlers
{{ blp :handle="'page_builder.' + id + '.members'" }}
```

## Handle resolution

- Inside a set, a plain handle resolves to the innermost set's field first, then falls back to a top-level field.
- Marked child elements still take priority when clicked.
- An unmatched handle or path logs a warning in the browser console.

## Pitfalls

- Unmatched images, links or untagged content inside a set select the surrounding set.
- Untagged content outside any set (such as related entries) selects nothing until you add the attribute.
- Third-party iframes (such as YouTube or Vimeo) capture clicks; put the attribute on a padded wrapper or caption ("Show in preview" still outlines the embed).
- Add table or list fields that your templates compare (such as `yes` or `no`) to `ignore_handles` in [config/statamic/better-live-preview.php](../config/statamic/better-live-preview.php).

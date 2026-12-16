<?php

declare(strict_types=1);

namespace ElSchneider\BetterLivePreview;

use Illuminate\Support\Collection;
use Statamic\Assets\Asset;
use Statamic\Contracts\Query\Builder;
use Statamic\Entries\Entry;
use Statamic\Fields\Field;
use Statamic\Fields\Fields;
use Statamic\Fieldtypes\Assets\Assets;
use Statamic\Fieldtypes\Bard;
use Statamic\Fieldtypes\Entries;
use Statamic\Fieldtypes\Grid;
use Statamic\Fieldtypes\Group;
use Statamic\Fieldtypes\Link;
use Statamic\Fieldtypes\Link\ArrayableLink;
use Statamic\Fieldtypes\Lists;
use Statamic\Fieldtypes\Markdown;
use Statamic\Fieldtypes\Relationship;
use Statamic\Fieldtypes\Replicator;
use Statamic\Fieldtypes\RowId;
use Statamic\Fieldtypes\Table;
use Statamic\Fieldtypes\Text;
use Statamic\Fieldtypes\Textarea;
use Statamic\Fieldtypes\Video;
use Statamic\Modifiers\Modify;
use Statamic\Support\Arr;
use Statamic\Support\Str;
use Statamic\Taxonomies\LocalizedTerm;
use Throwable;

use function array_filter;
use function array_key_exists;
use function array_key_first;
use function array_map;
use function array_search;
use function array_unique;
use function array_values;
use function in_array;
use function is_array;
use function is_object;
use function is_scalar;
use function is_string;
use function method_exists;
use function parse_str;
use function parse_url;
use function preg_match;
use function preg_match_all;
use function report;
use function rtrim;
use function str_contains;
use function str_ends_with;
use function strlen;
use function strpos;
use function strrpos;
use function strtolower;
use function strval;
use function substr;
use function trim;

/**
 * Appends a stega payload with the field path to every prose value of a Live Preview item
 * and describes the item's fields for the preview overlay.
 *
 * Paths name rows by their row id (`page_builder.a1b2c3d4.title`) instead of their index,
 * so they survive reordering between preview refreshes. Rows without an id fall back to the index.
 *
 * Entries that the item's entries fields point to are encoded too, one level deep, as sets of
 * their relation field: `related.0.excerpt` is the excerpt of the entry stored first in `related`.
 * Of their text fields only the title gets a payload; long text (textarea, Markdown, Bard) does too.
 *
 * @phpstan-type FieldInfo array{label: string, type: string, set?: string, urls?: list<string>, assets?: list<string>, videos?: list<string>}
 * @phpstan-type SetInfo array{label: string, type: string, parent: string, set?: string}
 * @phpstan-type FieldMap array{ref: string, fields: array<string, FieldInfo>, sets: array<string, SetInfo>}
 */
final class PreviewEncoder
{
    /**
     * Text and Bard: the payload goes before trailing whitespace only. `truncate` and `safe_truncate`
     * count it, and at the very end it is what gets cut, not the closing punctuation.
     */
    private const SPACE = '/\s*\z/u';

    /**
     * Markdown: the payload goes before trailing whitespace and sentence punctuation too, so it stays
     * inside closing emphasis, table rows and container lines; a rendering check guards the rest.
     * No `)` or `]`: in Markdown that ends with a link the payload would land in the link's URL.
     */
    private const TAIL = '/[\s.,;:!?…。、！？；：，．؟؛،۔।॥"\'”’»›」』）】〕〉》]*\z/u';

    /** An opening code or pre tag; `<code-block>` is another element. */
    private const CODE_OPEN = '~<(?:code|pre)(?=[\s/>])~i';

    private const CODE_CLOSE = '~</(?:code|pre)\s*>~i';

    private const YOUTUBE_HOST = '~^(?:(?:www\.|m\.)?youtube(?:-nocookie)?\.com|youtu\.be)$~';

    private const YOUTUBE_ID = '~^[A-Za-z0-9_-]{11}$~';

    /** A Vimeo video page or player: `/76979871`, `/video/…`, `/channels/staffpicks/…`, `/76979871/<privacy hash>`. */
    private const VIMEO_PATH = '~^/(?:video/|channels/[\w-]+/|groups/[\w-]+/videos/|manage/videos/)?(\d+)(?:/|$)~';

    /** @var array<string, FieldInfo> */
    private array $fields = [];

    /** @var array<string, SetInfo> */
    private array $sets = [];

    /**
     * Entries of the previewed item's entries fields, with their field path and stored position.
     * Null while encoding the related entries: only one level deep.
     *
     * @var list<array{string, int, Entry}>|null
     */
    private ?array $related = [];

    /**
     * @param  list<string>  $ignoredHandles
     */
    private function __construct(
        private readonly string $reference,
        private readonly array $ignoredHandles,
    ) {}

    /**
     * Encodes the item's values in place, and copies of the entries it relates to.
     * Live Preview keeps edited values in supplements (existing items) or in data (items being
     * created); both live only in this request's copy.
     *
     * @param  list<string>  $ignoredHandles
     * @return array{FieldMap, list<Entry>} the map and the encoded copies of related entries
     */
    public static function encode(Entry|LocalizedTerm $item, array $ignoredHandles): array
    {
        $encoder = new self($item->reference(), $ignoredHandles);
        $supplements = $item->supplements()->all();
        $data = $item->data()->all();

        foreach ($item->blueprint()->fields()->setParent($item)->all() as $handle => $field) {
            if (array_key_exists($handle, $supplements)) {
                $item->setSupplement($handle, $encoder->value($field, $supplements[$handle], $handle, null));
            } elseif (array_key_exists($handle, $data)) {
                $item->set($handle, $encoder->value($field, $data[$handle], $handle, null));
            }
        }

        $related = $encoder->related();

        return [['ref' => $encoder->reference, 'fields' => $encoder->fields, 'sets' => $encoder->sets], $related];
    }

    /**
     * Where the entry is in the stored ids, or a localization of it: core augments a stored id to
     * the entry's localization in the current site.
     *
     * @param  list<string>  $stored
     */
    private static function storedIndex(array $stored, Entry $entry): ?int
    {
        $index = array_search((string) $entry->id(), $stored, true);

        if ($index !== false) {
            return $index;
        }

        $root = $entry->root();
        $ids = array_map(strval(...), [$root->id(), ...$root->descendants()->map->id()->all()]);

        return array_key_first(array_filter($stored, fn (string $id) => in_array($id, $ids, true)));
    }

    /** Where the trailing part that the pattern matches starts. */
    private static function tailStart(string $value, string $tail = self::TAIL): int
    {
        preg_match($tail, $value, $match, PREG_OFFSET_CAPTURE);

        return $match[0][1] ?? strlen($value);
    }

    private static function insert(string $value, string $hidden, string $tail = self::TAIL): string
    {
        $at = self::tailStart($value, $tail);

        return substr($value, 0, $at).$hidden.substr($value, $at);
    }

    /** Whether every copy of the payload sits in text: not inside a tag, not in code. */
    private static function inTextOnly(string $html, string $hidden): bool
    {
        for ($at = strpos($html, $hidden); $at !== false; $at = strpos($html, $hidden, $at + 1)) {
            $before = substr($html, 0, $at);

            $open = strrpos($before, '<');
            $close = strrpos($before, '>');

            if ($open !== false && ($close === false || $open > $close)) {
                return false;
            }

            if (preg_match_all(self::CODE_OPEN, $before) > preg_match_all(self::CODE_CLOSE, $before)) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  array<mixed>  $node
     */
    private static function isCode(array $node): bool
    {
        foreach (is_array($node['marks'] ?? null) ? $node['marks'] : [] as $mark) {
            if (is_array($mark) && ($mark['type'] ?? null) === 'code') {
                return true;
            }
        }

        return false;
    }

    /**
     * `youtube:<id>` or `vimeo:<id>`; '' for other YouTube and Vimeo URLs (playlists, live
     * streams), whose generic paths would match every other one; null for other sites.
     */
    private static function videoId(string $url): ?string
    {
        $parts = parse_url(preg_match('~^[a-z][a-z0-9+.-]*://~i', $url) === 1 ? $url : 'https://'.$url) ?: [];
        $host = strtolower($parts['host'] ?? '');
        $urlPath = $parts['path'] ?? '';

        if (preg_match(self::YOUTUBE_HOST, $host) === 1) {
            parse_str($parts['query'] ?? '', $query);
            $pattern = $host === 'youtu.be' ? '~^/([^/]+)/?$~' : '~^/(?:embed|shorts|live)/([^/]+)/?$~';
            $id = trim(preg_match($pattern, $urlPath, $match) === 1 ? $match[1] : (is_string($query['v'] ?? null) ? $query['v'] : ''));

            return preg_match(self::YOUTUBE_ID, $id) === 1 && ! in_array($id, ['videoseries', 'live_stream'], true) ? 'youtube:'.$id : '';
        }

        if (preg_match('~(?:^|\.)vimeo\.com$~', $host) === 1) {
            return preg_match(self::VIMEO_PATH, $urlPath, $match) === 1 ? 'vimeo:'.$match[1] : '';
        }

        return null;
    }

    /**
     * Encodes a copy of each related entry as a set of its relation field. An entry in several
     * relation fields keeps the first.
     *
     * @return list<Entry>
     */
    private function related(): array
    {
        $found = $this->related ?? [];
        $this->related = null;
        $copies = [];

        foreach ($found as [$path, $index, $entry]) {
            $reference = $entry->reference();

            if ($reference === $this->reference || isset($copies[$reference])) {
                continue;
            }

            $setPath = $path.'.'.$index;
            $this->sets[$setPath] = [
                'label' => (string) ($entry->value('title') ?? $entry->id()),
                'type' => '',
                'parent' => $path,
                ...$this->parentSet($path),
            ];
            $copies[$reference] = $this->relatedCopy($entry, $setPath);
        }

        return array_values($copies);
    }

    /**
     * Encodes a copy's values as supplements, which this request renders. Values include those
     * inherited from the origin and the collection's cascade, merged as core does, without
     * running computed callbacks.
     */
    private function relatedCopy(Entry $entry, string $setPath): Entry
    {
        // clone copies data and supplements, so the instance the repository hands out stays clean.
        $copy = clone $entry;
        $fields = $copy->blueprint()->fields()->setParent($copy)->all();
        // In one process (Octane, tests) the repository may hand out the copy of an earlier preview.
        $copy->supplements()->forget($fields->keys()->all());
        $values = $copy->collection()->cascade();

        foreach ($copy->ancestors()->reverse() as $ancestor) {
            $values = $values->merge($ancestor->data());
        }

        $values = $values->merge($copy->data())->except($copy->computedKeys()->all())->all();

        foreach ($fields as $handle => $field) {
            if (array_key_exists($handle, $values)) {
                $value = $this->value($field, $values[$handle], $setPath.'.'.$handle, $setPath);

                if ($value !== $values[$handle]) {
                    $copy->setSupplement($handle, $value);
                }
            }
        }

        return $copy;
    }

    private function value(Field $field, mixed $value, string $path, ?string $set): mixed
    {
        $fieldtype = $field->fieldtype();
        $info = ['label' => (string) $field->display(), 'type' => (string) $field->type()];

        if ($set !== null) {
            $info['set'] = $set;
        }

        $this->fields[$path] = $info;

        if ($value === null || $value === '' || $value === []) {
            return $value;
        }

        return match (true) {
            $fieldtype instanceof Bard => is_array($value) ? $this->bard($fieldtype, $field, $value, $path) : $this->text($field, $value, $path),
            $fieldtype instanceof Replicator, $fieldtype instanceof Grid => is_array($value) ? $this->rows($fieldtype, $field, $value, $path) : $value,
            $fieldtype instanceof Group => is_array($value) ? $this->group($fieldtype->fields(), $value, $path.'.', $set) : $value,
            $fieldtype instanceof Text => in_array($field->get('input_type', 'text'), ['text', null], true) ? $this->text($field, $value, $path) : $value,
            $fieldtype instanceof Textarea => $this->text($field, $value, $path),
            $fieldtype instanceof Lists => is_array($value) ? array_map(fn (mixed $item): mixed => $this->text($field, $item, $path), $value) : $value,
            $fieldtype instanceof Table => is_array($value) ? $this->table($field, $value, $path) : $value,
            $fieldtype instanceof Video => is_string($value) ? $this->video($value, $path) : $value,
            $fieldtype instanceof Markdown => $this->markdown($fieldtype, $field, $value, $path),
            $fieldtype instanceof Assets => $this->targets($field, $value, $path),
            // Related entries' own relations are not mapped: one level deep, without their queries.
            $fieldtype instanceof Relationship, $fieldtype instanceof Link => $this->related === null ? $value : $this->targets($field, $value, $path),
            default => $value,
        };
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    private function group(Fields $fields, array $values, string $prefix, ?string $set): array
    {
        foreach ($fields->all() as $handle => $field) {
            if (array_key_exists($handle, $values)) {
                $values[$handle] = $this->value($field, $values[$handle], $prefix.$handle, $set);
            }
        }

        return $values;
    }

    /**
     * @param  array<int|string, mixed>  $rows
     * @return array<int|string, mixed>
     */
    private function rows(Replicator|Grid $fieldtype, Field $field, array $rows, string $path): array
    {
        $idHandle = app(RowId::class)->handle();
        $sets = $fieldtype instanceof Replicator ? $fieldtype->flattenedSetsConfig() : null;

        foreach ($rows as $index => $row) {
            // Templates don't get disabled replicator sets; grids have no such thing, `enabled` is just a column there.
            if (! is_array($row) || ($sets !== null && ($row['enabled'] ?? true) === false)) {
                continue;
            }

            $rowPath = $path.'.'.($row[$idHandle] ?? $index);
            $type = (string) ($row['type'] ?? '');

            $this->sets[$rowPath] = [
                'label' => $sets === null
                    ? __('Row :number', ['number' => (int) $index + 1])
                    : (string) __($sets->get($type)['display'] ?? Str::headline($type)),
                'type' => $type,
                'parent' => $path,
                ...$this->parentSet($path),
            ];

            $fields = $fieldtype instanceof Grid ? $fieldtype->fields() : $fieldtype->fields($type);
            $rows[$index] = $this->group($fields, $row, $rowPath.'.', $rowPath);
        }

        return $rows;
    }

    /**
     * @param  array<int, mixed>  $nodes
     * @return array<int, mixed>
     */
    private function bard(Bard $fieldtype, Field $field, array $nodes, string $path): array
    {
        $sets = $fieldtype->flattenedSetsConfig();

        foreach ($nodes as $index => $node) {
            if (! is_array($node) || ($node['type'] ?? null) !== 'set' || ! is_array($node['attrs']['values'] ?? null) || ($node['attrs']['enabled'] ?? true) === false) {
                continue;
            }

            $rowPath = $path.'.'.($node['attrs']['id'] ?? $index);
            $type = (string) ($node['attrs']['values']['type'] ?? '');

            $this->sets[$rowPath] = [
                'label' => (string) __($sets->get($type)['display'] ?? Str::headline($type)),
                'type' => $type,
                'parent' => $path,
                ...$this->parentSet($path),
            ];

            $nodes[$index]['attrs']['values'] = $this->group($fieldtype->fields($type), $node['attrs']['values'], $rowPath.'.', $rowPath);
        }

        return $this->isIgnored($field) ? $nodes : $this->appendToTextblocks($nodes, $this->hidden($path));
    }

    /**
     * Adds the payload to the last text node of every block but code, so each paragraph,
     * heading and list item maps to the field on its own.
     *
     * @param  array<int, mixed>  $nodes
     * @return array<int, mixed>
     */
    private function appendToTextblocks(array $nodes, string $hidden): array
    {
        $last = null;

        foreach ($nodes as $index => $node) {
            if (! is_array($node) || in_array($node['type'] ?? null, ['set', 'codeBlock'], true)) {
                continue;
            }

            if (($node['type'] ?? null) === 'text') {
                if (is_string($node['text'] ?? null) && trim($node['text']) !== '' && ! self::isCode($node)) {
                    $last = $index;
                }

                continue;
            }

            if (is_array($node['content'] ?? null)) {
                $nodes[$index]['content'] = $this->appendToTextblocks($node['content'], $hidden);
            }
        }

        if ($last !== null) {
            $nodes[$last]['text'] = self::insert($nodes[$last]['text'], $hidden, self::SPACE);
        }

        return $nodes;
    }

    private function text(Field $field, mixed $value, string $path): mixed
    {
        // Related items keep short text (a role, a company, list items, table cells) as is: templates compare it and use it as data.
        $fieldtype = $field->fieldtype();
        $shortText = $this->related === null && $field->handle() !== 'title' && ! $fieldtype instanceof Textarea && ! $fieldtype instanceof Bard;

        if (! is_string($value) || $shortText || $this->isIgnored($field) || ! Stega::isProse($value)) {
            return $value;
        }

        return self::insert($value, $this->hidden($path), self::SPACE);
    }

    /**
     * Markdown extensions (containers, tables, attributes, highlighters) differ per site, so instead
     * of listing the endings a payload breaks, the value keeps its payload only if it renders the
     * same without it and the payload lands in text.
     */
    private function markdown(Markdown $fieldtype, Field $field, mixed $value, string $path): mixed
    {
        if (! is_string($value) || $this->isIgnored($field) || ! Stega::isProse($value)) {
            return $value;
        }

        // Right after raw HTML the payload would sit between tags, which the stripped output can't tell.
        if (str_ends_with(rtrim(substr($value, 0, self::tailStart($value))), '>')) {
            return $value;
        }

        $hidden = $this->hidden($path);
        $encoded = self::insert($value, $hidden);

        try {
            $html = $fieldtype->augment($value);
            $encodedHtml = $fieldtype->augment($encoded);
        } catch (Throwable $e) {
            // The template reports it if it renders the field.
            report($e);

            return $value;
        }

        $keeps = is_string($html) && is_string($encodedHtml) && str_contains($encodedHtml, $hidden)
            && self::inTextOnly($encodedHtml, $hidden) && Stega::strip($encodedHtml) === $html;

        return $keeps ? $encoded : $value;
    }

    /**
     * @param  array<int|string, mixed>  $rows
     * @return array<int|string, mixed>
     */
    private function table(Field $field, array $rows, string $path): array
    {
        foreach ($rows as $index => $row) {
            if (is_array($row) && is_array($row['cells'] ?? null)) {
                $rows[$index]['cells'] = array_map(fn (mixed $cell): mixed => $this->text($field, $cell, $path), $row['cells']);
            }
        }

        return $rows;
    }

    /**
     * Records the YouTube or Vimeo video id, or the embed URL of other videos (files), so the
     * overlay can map players, thumbnails and watch links. The value stays: templates turn it into URLs.
     */
    private function video(string $value, string $path): string
    {
        $url = trim($value);
        $video = $url === '' ? '' : self::videoId($url);

        if ($video === null) {
            $embedUrl = Modify::value($url)->modify('embed_url');

            if (is_string($embedUrl) && $embedUrl !== '') {
                $this->fields[$path]['urls'] = [$embedUrl];
            }
        } elseif ($video !== '') {
            $this->fields[$path]['videos'] = [$video];
        }

        return $value;
    }

    /**
     * Records where assets and linked items render, so the overlay can map images and links
     * by their URL. Values stay untouched: URLs carry signatures and get compared.
     */
    private function targets(Field $field, mixed $value, string $path): mixed
    {
        try {
            $augmented = $field->fieldtype()->augment($value);
        } catch (Throwable $e) {
            // A broken reference must not break the preview; the template reports it if it renders the field.
            report($e);

            return $value;
        }

        // The query builder contract is empty; every implementation has get().
        if ($augmented instanceof Builder && method_exists($augmented, 'get')) {
            $augmented = $augmented->get();
        }

        $items = $augmented instanceof Collection ? $augmented->all() : [$augmented];

        // Positions in the stored ids, as in the publish form: the query leaves out drafts and missing entries.
        $stored = $field->fieldtype() instanceof Entries ? array_map(fn ($id) => is_scalar($id) ? (string) $id : '', array_values(Arr::wrap($value))) : [];
        $urls = [];
        $assets = [];

        foreach ($items as $item) {
            if ($item instanceof Asset) {
                $assets[] = $item->id();
            }

            if ($item instanceof Entry && $this->related !== null && ($index = self::storedIndex($stored, $item)) !== null) {
                $this->related[] = [$path, $index, $item];
            }

            $url = match (true) {
                $item instanceof ArrayableLink => $item->url(),
                is_object($item) && method_exists($item, 'url') => $item->url(),
                default => null,
            };

            if (is_string($url) && $url !== '') {
                $urls[] = $url;
            }
        }

        if ($urls !== []) {
            $this->fields[$path]['urls'] = array_values(array_unique($urls));
        }

        if ($assets !== []) {
            $this->fields[$path]['assets'] = $assets;
        }

        return $value;
    }

    /**
     * @return array{set?: string}
     */
    private function parentSet(string $fieldPath): array
    {
        $set = $this->fields[$fieldPath]['set'] ?? null;

        return $set === null ? [] : ['set' => $set];
    }

    private function isIgnored(Field $field): bool
    {
        return Str::is($this->ignoredHandles, (string) $field->handle());
    }

    /**
     * Only the path: the field map names the item, and every character counts against
     * modifiers like `length` and `safe_truncate`.
     */
    private function hidden(string $path): string
    {
        return Stega::encode(['path' => $path]);
    }
}

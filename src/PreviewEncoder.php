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
use Statamic\Fieldtypes\Grid;
use Statamic\Fieldtypes\Group;
use Statamic\Fieldtypes\Link;
use Statamic\Fieldtypes\Link\ArrayableLink;
use Statamic\Fieldtypes\Markdown;
use Statamic\Fieldtypes\Relationship;
use Statamic\Fieldtypes\Replicator;
use Statamic\Fieldtypes\RowId;
use Statamic\Fieldtypes\Text;
use Statamic\Fieldtypes\Textarea;
use Statamic\Support\Str;
use Statamic\Taxonomies\LocalizedTerm;
use Throwable;

use function array_key_exists;
use function array_unique;
use function array_values;
use function in_array;
use function is_array;
use function is_object;
use function is_string;
use function method_exists;
use function preg_match;
use function report;
use function rtrim;
use function trim;

/**
 * Appends a stega payload with the field path to every prose value of a Live Preview item
 * and describes the item's fields for the preview overlay.
 *
 * Paths name rows by their row id (`page_builder.a1b2c3d4.title`) instead of their index,
 * so they survive reordering between preview refreshes. Rows without an id fall back to the index.
 *
 * @phpstan-type FieldInfo array{label: string, type: string, set?: string, urls?: list<string>, assets?: list<string>}
 * @phpstan-type SetInfo array{label: string, type: string, parent: string, set?: string}
 * @phpstan-type FieldMap array{ref: string, fields: array<string, FieldInfo>, sets: array<string, SetInfo>}
 */
final class PreviewEncoder
{
    /** A last Markdown line that is block syntax: a code fence, a thematic break or setext underline, a link reference definition. */
    private const MARKDOWN_BLOCK_END = '/(?:^|\n) {0,3}(?:```|~~~|(?:[-*_][ \t]*){3,}$|(?:=+|-+)[ \t]*$|\[[^\]\n]+\]:)[^\n]*$/';

    /** @var array<string, FieldInfo> */
    private array $fields = [];

    /** @var array<string, SetInfo> */
    private array $sets = [];

    /**
     * @param  list<string>  $ignoredHandles
     */
    private function __construct(
        private readonly string $reference,
        private readonly array $ignoredHandles,
    ) {}

    /**
     * Encodes the item's values in place. Live Preview keeps edited values in supplements
     * (existing items) or in data (items being created); both live only in this request's copy.
     *
     * @param  list<string>  $ignoredHandles
     * @return FieldMap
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

        return ['ref' => $encoder->reference, 'fields' => $encoder->fields, 'sets' => $encoder->sets];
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
            // A payload after a closing fence, a rule, a setext underline or a link reference turns it into text.
            $fieldtype instanceof Markdown => is_string($value) && preg_match(self::MARKDOWN_BLOCK_END, rtrim($value)) === 1 ? $value : $this->text($field, $value, $path),
            $fieldtype instanceof Assets, $fieldtype instanceof Relationship, $fieldtype instanceof Link => $this->targets($field, $value, $path),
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
            if (! is_array($row)) {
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
            if (! is_array($node) || ($node['type'] ?? null) !== 'set' || ! is_array($node['attrs']['values'] ?? null)) {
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
     * Appends the payload to the last text node of every block, so each paragraph,
     * heading and list item maps to the field on its own.
     *
     * @param  array<int, mixed>  $nodes
     * @return array<int, mixed>
     */
    private function appendToTextblocks(array $nodes, string $hidden): array
    {
        $last = null;

        foreach ($nodes as $index => $node) {
            if (! is_array($node) || ($node['type'] ?? null) === 'set') {
                continue;
            }

            if (($node['type'] ?? null) === 'text') {
                if (is_string($node['text'] ?? null) && trim($node['text']) !== '') {
                    $last = $index;
                }

                continue;
            }

            if (is_array($node['content'] ?? null)) {
                $nodes[$index]['content'] = $this->appendToTextblocks($node['content'], $hidden);
            }
        }

        if ($last !== null) {
            $nodes[$last]['text'] .= $hidden;
        }

        return $nodes;
    }

    private function text(Field $field, mixed $value, string $path): mixed
    {
        if (! is_string($value) || $this->isIgnored($field) || ! Stega::isProse($value)) {
            return $value;
        }

        return $value.$this->hidden($path);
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

        $urls = [];
        $assets = [];

        foreach ($items as $item) {
            if ($item instanceof Asset) {
                $assets[] = $item->id();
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

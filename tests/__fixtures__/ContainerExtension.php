<?php

declare(strict_types=1);

namespace Tests\__fixtures__;

use League\CommonMark\Environment\EnvironmentBuilderInterface;
use League\CommonMark\Extension\CommonMark\Node\Block\BlockQuote;
use League\CommonMark\Extension\ExtensionInterface;
use League\CommonMark\Node\Block\AbstractBlock;
use League\CommonMark\Parser\Block\AbstractBlockContinueParser;
use League\CommonMark\Parser\Block\BlockContinue;
use League\CommonMark\Parser\Block\BlockContinueParserInterface;
use League\CommonMark\Parser\Block\BlockStart;
use League\CommonMark\Parser\Block\BlockStartParserInterface;
use League\CommonMark\Parser\Cursor;
use League\CommonMark\Parser\MarkdownParserStateInterface;

/**
 * A site-specific block like the ones a payload must not break: `::: tip` … `:::`, where the
 * closing line has to be `:::` alone. Renders as a blockquote to reuse core's renderer.
 */
final class ContainerExtension implements ExtensionInterface
{
    public function register(EnvironmentBuilderInterface $environment): void
    {
        $environment->addBlockStartParser(new class implements BlockStartParserInterface
        {
            public function tryStart(Cursor $cursor, MarkdownParserStateInterface $parserState): ?BlockStart
            {
                if ($cursor->isIndented() || $cursor->match('/^::: *\w+ *$/') === null) {
                    return BlockStart::none();
                }

                return BlockStart::of(new class extends AbstractBlockContinueParser
                {
                    private BlockQuote $block;

                    public function __construct()
                    {
                        $this->block = new BlockQuote;
                    }

                    public function getBlock(): BlockQuote
                    {
                        return $this->block;
                    }

                    public function isContainer(): bool
                    {
                        return true;
                    }

                    public function canContain(AbstractBlock $childBlock): bool
                    {
                        return true;
                    }

                    public function tryContinue(Cursor $cursor, BlockContinueParserInterface $activeBlockParser): ?BlockContinue
                    {
                        return $cursor->match('/^::: *$/') === null ? BlockContinue::at($cursor) : BlockContinue::finished();
                    }
                })->at($cursor);
            }
        });
    }
}

<?php

// Layout of a report workbook's "Summary" sheet: each part under a bold heading with an empty row
// before the next, label-value pairs down column A, and tables laid out across as wide as they need.

namespace App\Exports\Report;

use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;

final class SummaryLayout
{
    /** Width of column A: the labels and each table's first column. */
    public const LABEL_WIDTH = 30;

    /** Width of every other column; a longer word wraps inside it. */
    public const COLUMN_WIDTH = 24;

    /** @var list<list<mixed>> */
    private array $rows = [];

    /** @var list<int> sheet rows of part headings */
    private array $headings = [];

    /** @var list<int> sheet rows of table heading rows */
    private array $tableHeads = [];

    /** @var list<int> sheet rows of table body rows */
    private array $tableBodies = [];

    /** @var list<int> sheet rows of label-value pairs */
    private array $pairRows = [];

    /** @var array<string, string> cell → number format */
    private array $formats = [];

    /** Bold heading that starts a part; every part after the first has an empty row before it. */
    public function part(string $heading): self
    {
        $this->gap();
        $this->rows[] = [$heading];
        $this->headings[] = count($this->rows);

        return $this;
    }

    /** An empty row, unless the sheet has none yet. The writer keeps a row holding one null and drops an empty one. */
    public function gap(): self
    {
        if ($this->rows !== []) {
            $this->rows[] = [null];
        }

        return $this;
    }

    /**
     * Label in column A, its value beside it in B.
     *
     * @param  list<list<mixed>>  $pairs
     */
    public function pairs(array $pairs): self
    {
        foreach ($pairs as $pair) {
            $this->rows[] = $pair;
            $this->pairRows[] = count($this->rows);
        }

        return $this;
    }

    /**
     * A table across the sheet: a bold heading row, then its rows; cells stay numeric.
     *
     * @param  list<string>  $head
     * @param  list<list<mixed>>  $rows
     * @param  array<int, string|null>  $formats  column index → number format; a column left out groups whole numbers by thousands
     */
    public function table(array $head, array $rows, array $formats = []): self
    {
        $this->rows[] = $head;
        $this->tableHeads[] = count($this->rows);
        foreach ($rows as $cells) {
            $this->rows[] = $cells;
            $row = count($this->rows);
            $this->tableBodies[] = $row;
            foreach (array_values($cells) as $c => $value) {
                $format = array_key_exists($c, $formats) ? $formats[$c] : (is_int($value) ? '#,##0' : null);
                if ($format !== null && $value !== null) {
                    $this->formats[Coordinate::stringFromColumnIndex($c + 1).$row] = $format;
                }
            }
        }

        return $this;
    }

    /** @return list<list<mixed>> */
    public function rows(): array
    {
        return $this->rows;
    }

    /**
     * Fixed widths so a long word wraps instead of stretching a column; headings bold; table cells wrap and read
     * from the top; a pair's value sits at the left, beside its label.
     */
    public function style(Worksheet $sheet): void
    {
        $lastColumn = max(2, ...array_map(fn (array $cells) => count($cells), $this->rows));
        $sheet->getColumnDimension('A')->setWidth(self::LABEL_WIDTH);
        for ($c = 2; $c <= $lastColumn; $c++) {
            $sheet->getColumnDimension(Coordinate::stringFromColumnIndex($c))->setWidth(self::COLUMN_WIDTH);
        }
        $last = Coordinate::stringFromColumnIndex($lastColumn);

        foreach ($this->headings as $row) {
            $sheet->getStyle("A{$row}")->getFont()->setBold(true);
        }
        foreach ($this->tableHeads as $row) {
            $sheet->getStyle("A{$row}:{$last}{$row}")->getFont()->setBold(true);
        }
        foreach ([...$this->tableHeads, ...$this->tableBodies] as $row) {
            $sheet->getStyle("A{$row}:{$last}{$row}")->getAlignment()->setWrapText(true)->setVertical(Alignment::VERTICAL_TOP);
        }
        foreach ($this->pairRows as $row) {
            $sheet->getStyle("B{$row}")->getAlignment()->setHorizontal(Alignment::HORIZONTAL_LEFT);
        }
        foreach ($this->formats as $cell => $format) {
            $sheet->getStyle($cell)->getNumberFormat()->setFormatCode($format);
        }
    }
}

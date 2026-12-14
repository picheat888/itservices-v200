<?php

// Builds the employee import .xlsx template: the data sheet with a locked header and dropdowns, and the lists sheet they read.

namespace App\Exports\Employee;

use App\Models\Employee\Department;
use App\Models\Employee\Position;
use App\Models\Employee\Section;
use App\Support\EmployeeImportColumns as Columns;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\Cell\DataValidation;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Style\Alignment;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;
use PhpOffice\PhpSpreadsheet\Style\Protection;
use PhpOffice\PhpSpreadsheet\Worksheet\Worksheet;
use Symfony\Component\HttpFoundation\StreamedResponse;

class EmployeeImportTemplate
{
    private const FILE_NAME = 'employee-import-template.xlsx';

    private const DATE_FORMAT = 'dd/mm/yyyy';

    public function download(): StreamedResponse
    {
        $book = $this->build();

        return response()->streamDownload(function () use ($book): void {
            IOFactory::createWriter($book, 'Xlsx')->save('php://output');
        }, self::FILE_NAME, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ]);
    }

    public function build(): Spreadsheet
    {
        $book = new Spreadsheet;
        $data = $book->getActiveSheet();
        $data->setTitle(Columns::DATA_SHEET);
        $lists = $book->createSheet();

        $listRanges = $this->writeLists($lists);
        $this->writeData($data, $listRanges);
        $book->setActiveSheetIndex(0);

        return $book;
    }

    /**
     * Lists sheet: one column per list, header in row 1. Sections sit beside their department, grouped by department,
     * so the section dropdown can offer one department's block. Returns list name => absolute range.
     *
     * @return array<string, string>
     */
    private function writeLists(Worksheet $sheet): array
    {
        $sheet->setTitle(Columns::LISTS_SHEET);
        [$sectionNames, $sectionDepartments] = $this->sectionsByDepartment();
        $lists = [
            'departments' => ['แผนก', Department::query()->orderBy('name')->pluck('name')->all()],
            'sections' => ['หน่วยงาน', $sectionNames],
            'section_departments' => ['แผนกของหน่วยงาน', $sectionDepartments],
            'positions' => ['ตำแหน่ง', Position::query()->orderBy('title')->pluck('title')->all()],
        ];

        $ranges = [];
        $index = 1;
        foreach ($lists as $key => [$title, $values]) {
            $letter = Coordinate::stringFromColumnIndex($index++);
            $sheet->setCellValue("{$letter}1", $title);
            foreach (array_values($values) as $i => $value) {
                $sheet->setCellValueExplicit($letter.($i + 2), (string) $value, 'str');
            }
            $last = max(2, count($values) + 1);
            $ranges[$key] = "'".Columns::LISTS_SHEET."'!\${$letter}\$2:\${$letter}\${$last}";
            $sheet->getColumnDimension($letter)->setAutoSize(true);
        }

        return $ranges;
    }

    /**
     * Sections grouped by department name then section name, as two parallel columns.
     *
     * @return array{0: list<string>, 1: list<string>} section names and the department of each
     */
    private function sectionsByDepartment(): array
    {
        $sections = Section::query()->with('department:id,name')->get()
            ->filter(fn (Section $section): bool => $section->department !== null)
            ->sort(fn (Section $a, Section $b): int => [$a->department->name, $a->name] <=> [$b->department->name, $b->name])
            ->values();

        return [$sections->pluck('name')->all(), $sections->map(fn (Section $section): string => $section->department->name)->all()];
    }

    /**
     * List formula for the section column: the block of sections whose department equals the department cell of the same row.
     * Excel shifts the relative row of the department cell for every row of the validation range.
     *
     * @param  array<string, string>  $listRanges
     */
    private function sectionsOfRowDepartment(array $listRanges, string $departmentLetter): string
    {
        $firstSection = strstr($listRanges['sections'], ':', true);
        $departments = $listRanges['section_departments'];
        $departmentCell = "\${$departmentLetter}2";

        return "OFFSET({$firstSection},MATCH({$departmentCell},{$departments},0)-1,0,COUNTIF({$departments},{$departmentCell}),1)";
    }

    /**
     * Data sheet: plain header in row 1, rows 2..MAX_ROWS+1 unlocked with dropdowns.
     *
     * @param  array<string, string>  $listRanges
     */
    private function writeData(Worksheet $sheet, array $listRanges): void
    {
        $lastRow = Columns::MAX_ROWS + 1;
        $departmentLetter = Coordinate::stringFromColumnIndex((int) array_search('department', Columns::keys(), true) + 1);

        foreach (Columns::COLUMNS as $i => $column) {
            $letter = Coordinate::stringFromColumnIndex($i + 1);
            // Column style covers rows 2 and below; row 1 is restyled as locked right after, so no empty cells are created
            $columnStyle = $sheet->getStyle($letter.':'.$letter);
            $columnStyle->getProtection()->setLocked(Protection::PROTECTION_UNPROTECTED);
            if ($column['text'] ?? false) {
                $columnStyle->getNumberFormat()->setFormatCode(NumberFormat::FORMAT_TEXT);
            } elseif ($column['date'] ?? false) {
                $columnStyle->getNumberFormat()->setFormatCode(self::DATE_FORMAT);
            }
            $sheet->getCell("{$letter}1")->setValueExplicit($column['header'], 'str');
            $sheet->getStyle("{$letter}1")->getNumberFormat()->setFormatCode(NumberFormat::FORMAT_GENERAL);
            $sheet->getStyle("{$letter}1")->getAlignment()->setVertical(Alignment::VERTICAL_CENTER);
            $sheet->getStyle("{$letter}1")->getProtection()->setLocked(Protection::PROTECTION_PROTECTED);

            $list = $column['list'] ?? null;
            if ($list === 'sections') {
                $this->addDropdown($sheet, $letter, $lastRow, $this->sectionsOfRowDepartment($listRanges, $departmentLetter));
            } elseif ($list !== null) {
                $this->addDropdown($sheet, $letter, $lastRow, $listRanges[$list]);
            }
            $sheet->getColumnDimension($letter)->setWidth(max(14, mb_strlen($column['header']) + 4));
        }

        $sheet->freezePane('A2');
        $protection = $sheet->getProtection();
        $protection->setSheet(true);
        foreach (['setInsertRows', 'setDeleteRows', 'setSort', 'setAutoFilter', 'setFormatCells', 'setFormatColumns', 'setFormatRows'] as $allow) {
            $protection->{$allow}(false);
        }
    }

    private function addDropdown(Worksheet $sheet, string $letter, int $lastRow, string $range): void
    {
        $validation = new DataValidation;
        $validation->setType(DataValidation::TYPE_LIST);
        $validation->setErrorStyle(DataValidation::STYLE_STOP);
        $validation->setAllowBlank(true);
        $validation->setShowDropDown(true);
        $validation->setShowErrorMessage(false);
        $validation->setFormula1($range);
        $sheet->setDataValidation("{$letter}2:{$letter}{$lastRow}", $validation);
    }
}

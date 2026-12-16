<?php

// The monitor TV's own endpoints: ask for a pairing code, wait for it to be paired, read the board and its people's photos.

namespace App\Http\Controllers\Api\Monitor;

use App\Http\Controllers\Controller;
use App\Services\Monitor\MonitorBoardService;
use App\Services\Monitor\MonitorPairingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class MonitorController extends Controller
{
    public function __construct(private readonly MonitorPairingService $pairing) {}

    public function requestCode(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->pairing->issueCode((string) $request->userAgent()), 'message' => 'success']);
    }

    public function pollPairing(string $pairingId): JsonResponse
    {
        return response()->json(['data' => $this->pairing->pollPairing($pairingId), 'message' => 'success']);
    }

    public function board(MonitorBoardService $board): JsonResponse
    {
        return response()->json(['data' => $board->board(), 'message' => 'success']);
    }

    /** The photo of someone the board shows; anyone else is not found. The id stays a number so an unpaired caller learns nothing. */
    public function photo(int $user, MonitorBoardService $board): StreamedResponse
    {
        $path = $board->photoPath($user);
        $disk = Storage::disk('local');
        abort_if($path === null || ! $disk->exists($path), 404);

        return $disk->response($path, null, [
            'Content-Type' => $disk->mimeType($path),
            'Cache-Control' => 'private, max-age=300',
        ]);
    }
}

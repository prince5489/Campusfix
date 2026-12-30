"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Input, Label, Select } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
type Created = { name: string; joinCode: string; adminCode: string };
export function AddPlace() {
  const [result, setResult] = useState<Created | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  return (
    <details className="rounded-2xl border border-gray-200 bg-white p-5">
      <summary className="cursor-pointer font-semibold text-primary">Add a place</summary>
      {result ? (
        <div className="mt-4 space-y-3 text-sm" role="status">
          <p className="font-bold">{result.name} is ready</p>
          <p>
            Student code <strong>{result.joinCode}</strong>
          </p>
          <p>
            Private admin invite <strong className="break-all">{result.adminCode}</strong>
          </p>
          <p>
            Share the private invite only with the named administrator. They have 14 days to register
            with their email. Copy it before closing this page.
          </p>
          <Button variant="secondary" onClick={() => setResult(null)}>
            Done
          </Button>
        </div>
      ) : (
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            const data = Object.fromEntries(new FormData(e.currentTarget));
            try {
              setResult(
                await apiFetch<Created>("/organizations", {
                  method: "POST",
                  body: JSON.stringify({ ...data, slug: "place-" + crypto.randomUUID() }),
                }),
              );
              void cache.invalidateQueries({ queryKey: ["super-orgs"] });
              void cache.invalidateQueries({ queryKey: ["super-health"] });
            } catch (e) {
              setError(e instanceof Error ? e.message : "Could not add place.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <div>
            <Label htmlFor="placeType">Place type</Label>
            <Select id="placeType" name="placeType">
              <option value="PG">Paying guest (PG)</option>
              <option value="HOSTEL">Hostel</option>
              <option value="INSTITUTE">Institute or college</option>
              <option value="SHARED_HOUSING">Shared flat or co-living</option>
              <option value="OTHER">Other student housing</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="placeName">Place name</Label>
            <Input required id="placeName" name="name" minLength={2} maxLength={160} />
          </div>
          <div>
            <Label htmlFor="city">City</Label>
            <Input required id="city" name="city" minLength={2} maxLength={80} />
          </div>
          <div>
            <Label htmlFor="contactEmail">Administrator email</Label>
            <Input type="email" required id="contactEmail" name="contactEmail" />
          </div>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            Create place
          </Button>
        </form>
      )}
    </details>
  );
}

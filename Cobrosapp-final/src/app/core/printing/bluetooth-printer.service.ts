import { Injectable } from '@angular/core';
import { BleClient, type BleService } from '@capacitor-community/bluetooth-le';
import type { PaymentReceipt } from '../domain/models';
import { buildReceiptBytes } from './escpos';

const DEVICE_KEY = 'cobranzas.printer';
/** Tamaño seguro para el MTU por defecto de BLE (23 bytes). */
const CHUNK = 20;
const CHUNK_DELAY_MS = 25;

interface SavedPrinter {
  deviceId: string;
  name: string;
}

interface WriteTarget {
  service: string;
  characteristic: string;
  withoutResponse: boolean;
}

/**
 * Impresión de recibos ESC/POS por Bluetooth Low Energy (RF-17).
 * Funciona con impresoras térmicas de 58 mm que exponen una característica de escritura BLE.
 * Las impresoras que solo usan Bluetooth clásico (SPP) no aparecen: para ellas queda la
 * impresión desde el diálogo del sistema.
 */
@Injectable({ providedIn: 'root' })
export class BluetoothPrinterService {
  private initialized = false;
  private target: WriteTarget | null = null;

  savedName(): string | null {
    return this.readSaved()?.name ?? null;
  }

  forget(): void {
    localStorage.removeItem(DEVICE_KEY);
    this.target = null;
  }

  async print(receipt: PaymentReceipt): Promise<string> {
    await this.ensureInitialized();
    let saved = this.readSaved();
    if (!saved) {
      saved = await this.pickPrinter();
    }
    try {
      await this.send(saved, buildReceiptBytes(receipt));
    } catch {
      // La impresora guardada pudo apagarse o cambiar: se pide elegirla de nuevo una vez.
      this.forget();
      saved = await this.pickPrinter();
      await this.send(saved, buildReceiptBytes(receipt));
    }
    return saved.name;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) {
      return;
    }
    await BleClient.initialize({ androidNeverForLocation: true });
    this.initialized = true;
  }

  private async pickPrinter(): Promise<SavedPrinter> {
    const device = await BleClient.requestDevice({
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb',
        '0000ff00-0000-1000-8000-00805f9b34fb',
        '0000ffe0-0000-1000-8000-00805f9b34fb',
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
      ],
    });
    const saved: SavedPrinter = { deviceId: device.deviceId, name: device.name || 'Impresora Bluetooth' };
    localStorage.setItem(DEVICE_KEY, JSON.stringify(saved));
    this.target = null;
    return saved;
  }

  private readSaved(): SavedPrinter | null {
    try {
      const raw = localStorage.getItem(DEVICE_KEY);
      return raw ? (JSON.parse(raw) as SavedPrinter) : null;
    } catch {
      return null;
    }
  }

  private async send(printer: SavedPrinter, data: Uint8Array): Promise<void> {
    await BleClient.connect(printer.deviceId, () => {
      this.target = null;
    });
    try {
      const target = this.target ?? (await this.findWriteTarget(printer.deviceId));
      this.target = target;
      for (let offset = 0; offset < data.length; offset += CHUNK) {
        const view = new DataView(data.buffer, data.byteOffset + offset, Math.min(CHUNK, data.length - offset));
        if (target.withoutResponse) {
          await BleClient.writeWithoutResponse(printer.deviceId, target.service, target.characteristic, view);
        } else {
          await BleClient.write(printer.deviceId, target.service, target.characteristic, view);
        }
        await new Promise((resolve) => setTimeout(resolve, CHUNK_DELAY_MS));
      }
    } finally {
      await BleClient.disconnect(printer.deviceId).catch(() => undefined);
    }
  }

  private async findWriteTarget(deviceId: string): Promise<WriteTarget> {
    const services: BleService[] = await BleClient.getServices(deviceId);
    for (const service of services) {
      for (const characteristic of service.characteristics) {
        const { write, writeWithoutResponse } = characteristic.properties;
        if (write || writeWithoutResponse) {
          return {
            service: service.uuid,
            characteristic: characteristic.uuid,
            withoutResponse: !write && !!writeWithoutResponse,
          };
        }
      }
    }
    throw new Error('La impresora no ofrece una característica de escritura compatible.');
  }
}

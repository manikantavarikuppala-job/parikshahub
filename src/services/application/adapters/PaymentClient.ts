import { config } from '../../../shared/config';
import { AppError } from '../../../shared/http/errors';
import { currentTraceId } from '../../../shared/logger';
import type { CircuitBreaker } from '../../../shared/resilience/circuitBreaker';

export interface PaymentOrderView {
  orderId: string;
  status: string;
  amountPaise: number;
  checkoutUrl: string | null;
}

/** What the application service needs from the payment service. */
export interface PaymentClient {
  createOrder(input: { purpose: 'APPLICATION_FEE'; referenceId: string; payerId: string; amountPaise: number }): Promise<PaymentOrderView>;
}

/** Calls the payment service's internal API with the internal token, through a circuit breaker. */
export class HttpPaymentClient implements PaymentClient {
  constructor(private readonly baseUrl: string, private readonly breaker: CircuitBreaker) {}

  async createOrder(input: { purpose: 'APPLICATION_FEE'; referenceId: string; payerId: string; amountPaise: number }): Promise<PaymentOrderView> {
    const res = await this.breaker.exec(async (signal) => {
      const r = await fetch(`${this.baseUrl}/internal/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-token': config.internalToken, 'x-trace-id': currentTraceId() },
        body: JSON.stringify(input),
        signal,
      });
      if (r.status >= 500) throw new AppError(503, 'PAYMENT_UNAVAILABLE', 'Payments are temporarily unavailable, try again shortly');
      return r;
    });
    const body = await res.json();
    // 4xx from the payment service (e.g. 409 already paid) is passed on to the candidate as is.
    if (!res.ok) throw new AppError(res.status, body?.error?.code ?? 'PAYMENT_ERROR', body?.error?.message ?? 'Payment failed');
    return body as PaymentOrderView;
  }
}

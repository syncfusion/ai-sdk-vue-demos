import { QRCodeGenerator } from '@syncfusion/ej2-barcode-generator';
import type { ChartModel } from '@syncfusion/ej2-charts';
import { Chart, BarSeries, Category, DataLabel, Tooltip } from '@syncfusion/ej2-charts';

import type { Component } from '../../../a2ui/surface';
import { defineComponent } from '../../../a2ui/surface';

Chart.Inject(BarSeries, Category, DataLabel, Tooltip);

/** The AI Workflow components an A2UI surface may use: the spending chart and the receive QR code. */
const workflowComponents: Record<string, Component> = {
  Chart: {
    props: {
      data: { type: 'array', required: true },
      xName: { type: 'string' },
      yName: { type: 'string' },
      height: { type: 'number' },
      format: { type: 'string' }
    },
    mount: (host, context) => {
      const chart = new Chart({
        ...options(context.props),
        loaded: () => {
          box.dataset.bkReady = '';
        }
      });
      const box = host.appendChild(document.createElement('div'));
      chart.appendTo(box);
      // The renderer mounts into a detached element, so the first draw cannot measure its width; redraw once it can, and on resize.
      let width = box.clientWidth;
      const watch = new ResizeObserver(() => {
        if (box.clientWidth && box.clientWidth !== width) {
          width = box.clientWidth;
          chart.refresh();
        }
      });
      watch.observe(box);
      return {
        update: (next) => {
          chart.series[0].dataSource = next.props.data as object[];
          chart.refresh();
        },
        destroy: () => {
          watch.disconnect();
          chart.destroy();
        }
      };
    }
  },
  QRCode: {
    props: { value: { type: 'string', required: true } },
    mount: (host, context) => {
      const box = host.appendChild(document.createElement('div'));
      box.className = 'bk-qr';
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', 'QR code with your account details');
      const code = new QRCodeGenerator({
        value: String(context.props.value),
        width: '140px',
        height: '140px',
        displayText: { visibility: false }
      });
      // The generator looks its element up by id, so it draws once the renderer has attached the card.
      let drawn = false;
      setTimeout(() => {
        if (context.signal.aborted) return;
        code.appendTo(box);
        drawn = true;
        box.dataset.bkReady = '';
      }, 0);
      return {
        update: () => undefined,
        destroy: () => {
          if (drawn) code.destroy();
        }
      };
    }
  }
};

function options(props: Record<string, unknown>): ChartModel {
  return {
    height: `${props.height ?? 200}px`,
    width: '100%',
    primaryXAxis: { valueType: 'Category' },
    primaryYAxis: { labelFormat: String(props.format ?? '{value}') },
    series: [
      {
        type: 'Bar',
        dataSource: props.data as object[],
        xName: String(props.xName ?? 'x'),
        yName: String(props.yName ?? 'y'),
        marker: { dataLabel: { visible: true } }
      }
    ],
    legendSettings: { visible: false },
    tooltip: { enable: true }
  };
}

for (const [name, component] of Object.entries(workflowComponents)) defineComponent(name, component);

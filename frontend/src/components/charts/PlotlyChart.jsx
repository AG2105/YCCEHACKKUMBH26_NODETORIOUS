import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-cartesian-dist-min';

const Plot = createPlotlyComponent(Plotly);

export default function PlotlyChart({ data, layout = {}, config = {}, style = { width: '100%', height: 340 } }) {
  return (
    <Plot
      data={data}
      layout={{
        autosize: true,
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { family: "'Helvetica Neue', Arial, sans-serif", color: '#21334b', size: 11 },
        margin: { t: 28, r: 18, b: 48, l: 56 },
        ...layout,
      }}
      config={{
        responsive: true,
        displaylogo: false,
        modeBarButtonsToRemove: ['lasso2d', 'select2d'],
        ...config,
      }}
      useResizeHandler
      style={style}
    />
  );
}
